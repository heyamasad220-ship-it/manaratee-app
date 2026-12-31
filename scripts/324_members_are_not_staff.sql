-- Security: people who join through the public link are members, not staff. Older rules let every
-- member act as staff. This closes the most sensitive ones and keeps family pages working.
-- Changes access only. No rows are added, changed or deleted. Safe to re-run.
-- If any step fails, nothing is changed. Run after 323_separate_records_by_organization.sql.

BEGIN;
SET LOCAL search_path = public;

-- ---------------------------------------------------------------------------
-- 1) One definition of staff, used everywhere
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.staff_org_ids(p_user_id uuid)
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  WITH identity AS (
    SELECT c.id FROM public.contacts c WHERE c.auth_user_id = p_user_id
    UNION
    SELECT om.assigned_contact_id
    FROM public.organization_members om
    WHERE om.user_id = p_user_id
      AND om.assigned_contact_id IS NOT NULL
      AND COALESCE(om.status, 'active') = 'active'
  )
  SELECT om.organization_id
  FROM public.organization_members om
  LEFT JOIN public.organization_roles r
    ON r.id = om.role_id AND r.organization_id = om.organization_id
  WHERE om.user_id = p_user_id
    AND COALESCE(om.status, 'active') = 'active'
    AND (
      om.role IN ('owner', 'super_admin', 'admin', 'coordinator')
      OR om.assigned_contact_id IS NOT NULL
      OR (
        lower(btrim(COALESCE(r.name, ''))) NOT IN ('', 'viewer', 'customer', 'member')
        AND EXISTS (
          SELECT 1 FROM public.role_permissions rp
          WHERE rp.organization_id = om.organization_id
            AND rp.role_id = om.role_id
            AND rp.enabled IS TRUE
        )
      )
    )
  UNION
  SELECT s.organization_id
  FROM public.staff s
  WHERE s.is_department_head IS TRUE
    AND s.department_id IS NOT NULL
    AND lower(COALESCE(s.status, '')) = 'active'
    AND s.contact_id IN (SELECT id FROM identity)
  UNION
  SELECT p.organization_id
  FROM public.programs p
  WHERE p.lead_contact_id IN (SELECT id FROM identity)
    AND COALESCE(p.status, '') <> 'archived';
$$;
REVOKE ALL ON FUNCTION private.staff_org_ids(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.auth_user_staff_org_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT private.staff_org_ids(auth.uid()); $$;

-- Used by the charge, billing and enrollment functions. It used to accept any member.
CREATE OR REPLACE FUNCTION public.is_org_staff(p_organization_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT p_organization_id IN (SELECT private.staff_org_ids(p_user_id)); $$;

-- Access rules run as the signed-in person, so they must be able to use these checks.
GRANT EXECUTE ON FUNCTION public.is_org_staff(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.auth_user_staff_org_ids() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.auth_user_is_platform_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_platform_admin IS TRUE)
  );
$$;
REVOKE ALL ON FUNCTION public.auth_user_is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auth_user_is_platform_admin() TO authenticated, service_role;

-- The signed-in person's own memberships, only where they are staff.
CREATE OR REPLACE VIEW public.staff_memberships WITH (security_invoker = true) AS
SELECT om.organization_id, om.user_id, COALESCE(om.status, 'active') AS status
FROM public.organization_members om
WHERE om.user_id = auth.uid()
  AND COALESCE(om.status, 'active') = 'active'
  AND om.organization_id IN (SELECT public.auth_user_staff_org_ids());
REVOKE ALL ON public.staff_memberships FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.staff_memberships TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2) Narrow the older rules from "any member" to "staff"
-- ---------------------------------------------------------------------------
DO $do$
DECLARE
  -- Private staff records. Families lose all access.
  v_staff_only constant text[] := ARRAY[
    'hr_attendance_records', 'hr_time_off_records', 'hr_job_roles', 'hr_positions', 'hr_teams',
    'hr_team_memberships', 'hr_team_positions', 'department_babysitting_income_entries',
    'department_babysitting_pay_entries', 'department_budget_periods', 'department_program_settings',
    'department_staff_hour_logs', 'department_staff_pay_entries', 'event_documents', 'event_expenses',
    'event_planning_places', 'event_planning_quotes', 'event_planning_sheets',
    'program_enrollment_status_history', 'program_waitlist_status_history',
    'program_registration_lifecycle_events', 'reservation_override_logs', 'transactional_email_log',
    'vendor_hub_booth_setup_templates', 'vendor_hub_booth_setup_template_lines',
    'vendor_hub_event_reminder_log', 'vendor_hub_participation_evaluations'
  ];
  -- Setup and catalog tables that family pages read. Families can look, only staff can change.
  v_read_only constant text[] := ARRAY[
    'departments', 'discount_tags', 'event_management_settings', 'event_types',
    'facility_inventory_items', 'membership_types', 'module_notification_settings',
    'organization_employee_benefits', 'program_billing_overrides', 'program_capacity_groups',
    'program_fee_options', 'program_offering_billing_periods', 'program_offering_discount_rules',
    'program_offering_fee_plan_components', 'program_offering_fee_plans',
    'program_offering_registration_questions', 'program_offerings', 'program_payment_settings',
    'program_registration_options', 'program_sessions', 'program_staff_assignments',
    'rental_addons', 'rental_space_pricing', 'room_setup_styles', 'ticketing_event_categories',
    'vendor_hub_booth_attribute_links', 'vendor_hub_booth_attributes',
    'vendor_hub_booth_type_attributes', 'vendor_hub_events', 'vendor_hub_vendor_types',
    'venue_rental_discount_policies', 'venue_rental_event_types', 'venue_rental_settings', 'venues'
  ];
  pol record;
  v_using text;
  v_check text;
  v_roles text;
  v_old_roles text;
  v_view_name text;
BEGIN
  FOR pol IN
    SELECT p.*
    FROM pg_policies p
    WHERE p.schemaname = 'public'
      AND p.tablename = ANY (v_staff_only || v_read_only)
      AND concat_ws(' ', p.qual, p.with_check) ~ '\m(organization_members|is_org_staff|auth_user_is_active_org_member)\M'
      AND concat_ws(' ', p.qual, p.with_check) !~ 'role'
      AND p.policyname NOT LIKE 'Members can view (%'
  LOOP
    -- Reading stays as it is on tables that family pages use.
    CONTINUE WHEN pol.cmd = 'SELECT' AND pol.tablename = ANY (v_read_only);

    v_using := regexp_replace(pol.qual, '\morganization_members\M', 'staff_memberships', 'g');
    v_using := regexp_replace(v_using, '\mauth_user_is_active_org_member\((\w+(?:\.\w+)*)\)', 'is_org_staff(\1, auth.uid())', 'g');
    v_check := regexp_replace(pol.with_check, '\morganization_members\M', 'staff_memberships', 'g');
    v_check := regexp_replace(v_check, '\mauth_user_is_active_org_member\((\w+(?:\.\w+)*)\)', 'is_org_staff(\1, auth.uid())', 'g');

    SELECT string_agg(CASE WHEN r = 'public' THEN 'authenticated' ELSE quote_ident(r) END, ', '),
           string_agg(CASE WHEN r = 'public' THEN 'PUBLIC' ELSE quote_ident(r) END, ', ')
    INTO v_roles, v_old_roles
    FROM unnest(pol.roles) AS r;

    EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, pol.tablename);
    EXECUTE format('CREATE POLICY %I ON public.%I AS %s FOR %s TO %s%s%s',
      pol.policyname, pol.tablename, pol.permissive, pol.cmd, v_roles,
      CASE WHEN v_using IS NOT NULL THEN ' USING (' || v_using || ')' ELSE '' END,
      CASE WHEN v_check IS NOT NULL THEN ' WITH CHECK (' || v_check || ')' ELSE '' END);

    -- The old rule also allowed reading. Keep that part for family pages.
    IF pol.cmd = 'ALL' AND pol.tablename = ANY (v_read_only)
       AND pol.qual ~ '\m(organization_members|auth_user_is_active_org_member)\M' THEN
      v_view_name := left('Members can view (' || pol.policyname, 62) || ')';
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_view_name, pol.tablename);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO %s USING (%s)',
        v_view_name, pol.tablename, v_old_roles, pol.qual);
    END IF;
  END LOOP;
END $do$;

-- ---------------------------------------------------------------------------
-- 3) Organizations: only admins edit theirs, only platform admins delete
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'organizations'
      AND cmd IN ('UPDATE', 'DELETE', 'ALL')
      AND concat_ws(' ', qual, with_check) ~ '\morganization_members\M'
      AND concat_ws(' ', qual, with_check) !~ 'role'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.organizations', pol.policyname);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Admins update own organization" ON public.organizations;
CREATE POLICY "Admins update own organization" ON public.organizations FOR UPDATE TO authenticated
  USING (id IN (
    SELECT om.organization_id FROM public.organization_members om
    WHERE om.user_id = auth.uid() AND COALESCE(om.status, 'active') = 'active'
      AND om.role IN ('owner', 'super_admin', 'admin')
  ))
  WITH CHECK (id IN (
    SELECT om.organization_id FROM public.organization_members om
    WHERE om.user_id = auth.uid() AND COALESCE(om.status, 'active') = 'active'
      AND om.role IN ('owner', 'super_admin', 'admin')
  ));

DROP POLICY IF EXISTS "Platform admins manage organizations" ON public.organizations;
CREATE POLICY "Platform admins manage organizations" ON public.organizations FOR ALL TO authenticated
  USING (public.auth_user_is_platform_admin())
  WITH CHECK (public.auth_user_is_platform_admin());

-- Plan, status and the connected Stripe account change only through the server or a platform admin.
CREATE OR REPLACE FUNCTION public.protect_organization_account_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_key text;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.auth_user_is_platform_admin() THEN
    RETURN NEW;
  END IF;
  SELECT n.key INTO v_key
  FROM jsonb_each(to_jsonb(NEW)) n
  JOIN jsonb_each(to_jsonb(OLD)) o ON o.key = n.key
  WHERE n.value IS DISTINCT FROM o.value
    AND (n.key IN ('id', 'status', 'plan_id', 'slug') OR n.key LIKE 'stripe%' OR n.key LIKE 'subscription%')
  LIMIT 1;
  IF v_key IS NOT NULL THEN
    RAISE EXCEPTION 'Only a platform admin can change %', v_key USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_organization_account_fields ON public.organizations;
CREATE TRIGGER protect_organization_account_fields
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.protect_organization_account_fields();

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Rules on the tables that still need work. Shows rules only, no records.
SELECT p.tablename,
  count(*) AS rules,
  string_agg(
    p.policyname || ' [' || p.cmd || ' to ' || array_to_string(p.roles, '/') || '] using: '
      || COALESCE(p.qual, '-') || ' check: ' || COALESCE(p.with_check, '-'),
    ' || ' ORDER BY p.cmd, p.policyname
  ) AS details
FROM pg_policies p
WHERE p.schemaname = 'public'
  AND p.tablename IN (
    SELECT q.tablename FROM pg_policies q
    WHERE q.schemaname = 'public'
      AND q.tablename <> 'organization_members'
      AND q.policyname NOT LIKE 'Members can view (%'
      AND concat_ws(' ', q.qual, q.with_check) ~ '\m(organization_members|auth_user_is_active_org_member)\M'
      AND concat_ws(' ', q.qual, q.with_check) !~ 'role'
      AND NOT (q.cmd = 'SELECT' AND NOT EXISTS (
        SELECT 1 FROM pg_policies w
        WHERE w.schemaname = 'public' AND w.tablename = q.tablename AND w.cmd <> 'SELECT'
          AND concat_ws(' ', w.qual, w.with_check) ~ '\m(organization_members|auth_user_is_active_org_member)\M'
          AND concat_ws(' ', w.qual, w.with_check) !~ 'role'
      ))
  )
GROUP BY p.tablename
ORDER BY p.tablename;
