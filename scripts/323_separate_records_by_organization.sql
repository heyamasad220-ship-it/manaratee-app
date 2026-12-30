-- Security: turns on row security for the remaining tables, separates records by organization,
-- and guards the enrollment functions so only that organization's staff can use them.
-- Changes access only. No rows are added, changed or deleted. Safe to re-run.
-- If any step fails, nothing is changed. Run after 322_donor_reports_by_organization.sql.
--
-- Who counts as staff: admin dashboard roles, a staff role with permissions, a work login assigned
-- to a person, Department Heads and Program Leads. Families who join through the public link are
-- members of the organization but are NOT staff.

BEGIN;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1) Who is asking
-- ---------------------------------------------------------------------------

-- Contacts this login acts as (own person record, or the person a work login is assigned to).
CREATE OR REPLACE FUNCTION public.auth_user_identity_contact_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT c.id FROM public.contacts c WHERE c.auth_user_id = auth.uid()
  UNION
  SELECT om.assigned_contact_id
  FROM public.organization_members om
  WHERE om.user_id = auth.uid()
    AND om.assigned_contact_id IS NOT NULL
    AND COALESCE(om.status, 'active') = 'active';
$$;

CREATE OR REPLACE FUNCTION public.auth_user_staff_org_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT om.organization_id
  FROM public.organization_members om
  LEFT JOIN public.organization_roles r
    ON r.id = om.role_id AND r.organization_id = om.organization_id
  WHERE om.user_id = auth.uid()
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
    AND s.contact_id IN (SELECT public.auth_user_identity_contact_ids())
  UNION
  SELECT p.organization_id
  FROM public.programs p
  WHERE p.lead_contact_id IN (SELECT public.auth_user_identity_contact_ids())
    AND COALESCE(p.status, '') <> 'archived';
$$;

-- Every organization this person belongs to, as staff, family, vendor or customer.
CREATE OR REPLACE FUNCTION public.auth_user_org_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT om.organization_id
  FROM public.organization_members om
  WHERE om.user_id = auth.uid() AND COALESCE(om.status, 'active') = 'active'
  UNION
  SELECT c.organization_id
  FROM public.contacts c
  WHERE c.auth_user_id = auth.uid() AND c.organization_id IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.auth_user_vendor_event_ids(p_staff_only boolean)
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT e.id
  FROM public.vendor_hub_events e
  WHERE CASE WHEN p_staff_only
    THEN e.organization_id IN (SELECT public.auth_user_staff_org_ids())
    ELSE e.organization_id IN (SELECT public.auth_user_org_ids())
  END;
$$;

CREATE OR REPLACE FUNCTION public.auth_user_staff_enrollment_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT e.id FROM public.program_enrollments e
  WHERE e.organization_id IN (SELECT public.auth_user_staff_org_ids());
$$;

CREATE OR REPLACE FUNCTION public.auth_user_is_org_staff_or_server(p_org_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT auth.uid() IS NULL OR p_org_id IN (SELECT public.auth_user_staff_org_ids());
$$;

CREATE OR REPLACE FUNCTION public.auth_user_is_platform_admin_or_server()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT auth.uid() IS NULL
    OR EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_platform_admin IS TRUE);
$$;

DO $$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'auth_user_identity_contact_ids()', 'auth_user_staff_org_ids()', 'auth_user_org_ids()',
    'auth_user_vendor_event_ids(boolean)', 'auth_user_staff_enrollment_ids()',
    'auth_user_is_org_staff_or_server(uuid)', 'auth_user_is_platform_admin_or_server()'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', fn);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 2) Turn on row security and clear older rules on these tables
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t text;
  pol record;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'age_groups', 'modules', 'organization_modules', 'plans', 'program_expenses',
    'program_extended_care', 'program_payment_plans', 'program_waitlist', 'programs',
    'schedule_activities', 'schedule_categories', 'schedule_sessions', 'staff',
    'staff_assignments', 'staff_departments', 'staff_documents', 'vendor_categories',
    'vendor_hub_booth_assignments', 'vendor_hub_booth_types', 'vendor_hub_booths',
    'vendor_hub_payments', 'vendor_hub_vendors', 'vendors',
    'program_schedule_items', 'program_discounts', 'payment_import_batches'
  ]
  LOOP
    FOR pol IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t
    LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, t);
    END LOOP;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', t);
  END LOOP;

  -- The app has no code that uses these.
  FOREACH t IN ARRAY ARRAY['age_groups', 'schedule_sessions', 'staff_departments', 'vendor_categories']
  LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t);
  END LOOP;

  -- Staff of the organization can read and change these.
  FOREACH t IN ARRAY ARRAY[
    'program_expenses', 'program_waitlist', 'programs', 'program_schedule_items',
    'program_discounts', 'staff', 'vendors'
  ]
  LOOP
    EXECUTE format(
      'CREATE POLICY "Staff manage own organization" ON public.%I FOR ALL TO authenticated '
      'USING (organization_id IN (SELECT public.auth_user_staff_org_ids())) '
      'WITH CHECK (organization_id IN (SELECT public.auth_user_staff_org_ids()))', t);
  END LOOP;

  -- Families and other members can also see these, but not change them.
  FOREACH t IN ARRAY ARRAY['programs', 'program_schedule_items', 'program_discounts', 'organization_modules']
  LOOP
    EXECUTE format(
      'CREATE POLICY "People view own organization" ON public.%I FOR SELECT TO authenticated '
      'USING (organization_id IN (SELECT public.auth_user_org_ids()))', t);
  END LOOP;

  -- Shared lists with no private information. Only the server changes them.
  FOREACH t IN ARRAY ARRAY['modules', 'plans', 'schedule_categories']
  LOOP
    EXECUTE format(
      'CREATE POLICY "Signed-in people can view" ON public.%I FOR SELECT TO authenticated USING (true)', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 3) Rules for tables that need their own
-- ---------------------------------------------------------------------------
CREATE POLICY "People view own staff record" ON public.staff FOR SELECT TO authenticated
  USING (contact_id IN (SELECT public.auth_user_identity_contact_ids()));

CREATE POLICY "Families view own waitlist entries" ON public.program_waitlist FOR SELECT TO authenticated
  USING (
    participant_contact_id IN (SELECT public.auth_user_contact_ids())
    OR public.auth_user_can_view_family_contact(organization_id, participant_contact_id)
  );

CREATE POLICY "Staff manage own organization" ON public.program_payment_plans FOR ALL TO authenticated
  USING (
    organization_id IN (SELECT public.auth_user_staff_org_ids())
    OR (organization_id IS NULL AND enrollment_id IN (SELECT public.auth_user_staff_enrollment_ids()))
  )
  WITH CHECK (
    organization_id IN (SELECT public.auth_user_staff_org_ids())
    AND enrollment_id IN (SELECT public.auth_user_staff_enrollment_ids())
  );

CREATE POLICY "Staff manage own organization" ON public.program_extended_care FOR ALL TO authenticated
  USING (enrollment_id IN (SELECT public.auth_user_staff_enrollment_ids()))
  WITH CHECK (enrollment_id IN (SELECT public.auth_user_staff_enrollment_ids()));

CREATE POLICY "Staff manage own organization" ON public.schedule_activities FOR ALL TO authenticated
  USING (program_id IN (
    SELECT p.id FROM public.programs p
    WHERE p.organization_id IN (SELECT public.auth_user_staff_org_ids())
  ))
  WITH CHECK (program_id IN (
    SELECT p.id FROM public.programs p
    WHERE p.organization_id IN (SELECT public.auth_user_staff_org_ids())
  ));

CREATE POLICY "Staff manage own organization" ON public.staff_assignments FOR ALL TO authenticated
  USING (staff_id IN (
    SELECT s.id FROM public.staff s
    WHERE s.organization_id IN (SELECT public.auth_user_staff_org_ids())
  ))
  WITH CHECK (staff_id IN (
    SELECT s.id FROM public.staff s
    WHERE s.organization_id IN (SELECT public.auth_user_staff_org_ids())
  ));

CREATE POLICY "Staff manage own organization" ON public.staff_documents FOR ALL TO authenticated
  USING (staff_id IN (
    SELECT s.id FROM public.staff s
    WHERE s.organization_id IN (SELECT public.auth_user_staff_org_ids())
  ))
  WITH CHECK (staff_id IN (
    SELECT s.id FROM public.staff s
    WHERE s.organization_id IN (SELECT public.auth_user_staff_org_ids())
  ));

CREATE POLICY "Donation staff manage imports" ON public.payment_import_batches FOR ALL TO authenticated
  USING (public.auth_user_can_open_donor_reports(organization_id))
  WITH CHECK (public.auth_user_can_open_donor_reports(organization_id));

-- Vendor Hub: staff manage; vendors see open booths, and only their own reservations and payments.
CREATE POLICY "Staff manage own events" ON public.vendor_hub_booths FOR ALL TO authenticated
  USING (event_id IN (SELECT public.auth_user_vendor_event_ids(true)))
  WITH CHECK (event_id IN (SELECT public.auth_user_vendor_event_ids(true)));
CREATE POLICY "People view booths in own organization" ON public.vendor_hub_booths FOR SELECT TO authenticated
  USING (event_id IN (SELECT public.auth_user_vendor_event_ids(false)));

CREATE POLICY "Staff manage own booth types" ON public.vendor_hub_booth_types FOR ALL TO authenticated
  USING (
    organization_id IN (SELECT public.auth_user_staff_org_ids())
    OR event_id IN (SELECT public.auth_user_vendor_event_ids(true))
  )
  WITH CHECK (
    (organization_id IS NOT NULL OR event_id IS NOT NULL)
    AND (organization_id IS NULL OR organization_id IN (SELECT public.auth_user_staff_org_ids()))
    AND (event_id IS NULL OR event_id IN (SELECT public.auth_user_vendor_event_ids(true)))
  );
CREATE POLICY "People view booth types in own organization" ON public.vendor_hub_booth_types FOR SELECT TO authenticated
  USING (
    organization_id IN (SELECT public.auth_user_org_ids())
    OR event_id IN (SELECT public.auth_user_vendor_event_ids(false))
  );

CREATE POLICY "Staff manage own events" ON public.vendor_hub_booth_assignments FOR ALL TO authenticated
  USING (event_id IN (SELECT public.auth_user_vendor_event_ids(true)))
  WITH CHECK (event_id IN (SELECT public.auth_user_vendor_event_ids(true)));
CREATE POLICY "Vendors view own reservations" ON public.vendor_hub_booth_assignments FOR SELECT TO authenticated
  USING (contact_id IN (SELECT public.auth_user_contact_ids()));

CREATE POLICY "Staff manage own events" ON public.vendor_hub_payments FOR ALL TO authenticated
  USING (event_id IN (SELECT public.auth_user_vendor_event_ids(true)))
  WITH CHECK (event_id IN (SELECT public.auth_user_vendor_event_ids(true)));
CREATE POLICY "Vendors view own payments" ON public.vendor_hub_payments FOR SELECT TO authenticated
  USING (
    contact_id IN (SELECT public.auth_user_contact_ids())
    OR booth_assignment_id IN (
      SELECT a.id FROM public.vendor_hub_booth_assignments a
      WHERE a.contact_id IN (SELECT public.auth_user_contact_ids())
    )
  );

CREATE POLICY "Staff view vendors at own events" ON public.vendor_hub_vendors FOR SELECT TO authenticated
  USING (id IN (
    SELECT a.vendor_id FROM public.vendor_hub_booth_assignments a
    WHERE a.event_id IN (SELECT public.auth_user_vendor_event_ids(true))
  ));

-- ---------------------------------------------------------------------------
-- 4) Views follow the access rules of the person looking
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v text;
BEGIN
  FOREACH v IN ARRAY ARRAY['my_sidebar_modules', 'organization_sidebar_modules', 'organization_users']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_class WHERE oid = to_regclass('public.' || v) AND relkind = 'v') THEN
      EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)', v);
      EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', v);
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 5) Guard the functions the app calls directly
-- ---------------------------------------------------------------------------
DO $do$
DECLARE
  fn record;
  v_types text;
  v_args text;
  v_result text;
  v_call text;
  v_guard text;
  v_body text;
BEGIN
  FOR fn IN
    SELECT p.oid, p.proname, p.pronargs, p.proretset, p.provolatile, p.proargnames
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef AND p.prokind = 'f'
      AND p.proname IN (
        'admin_override_enrollment_status', 'advance_enrollment_status', 'cancel_enrollment',
        'promote_waitlist', 'remove_waitlist', 'find_duplicate_venue_rental_blocks',
        'assign_plan_to_organization'
      )
      AND p.prosrc !~ '_or_server\('
  LOOP
    IF fn.proargnames[1] IS DISTINCT FROM 'p_organization_id' THEN
      RAISE EXCEPTION 'Unexpected first argument on %', fn.proname;
    END IF;

    v_types := pg_get_function_identity_arguments(fn.oid);
    v_args := pg_get_function_arguments(fn.oid);
    v_result := pg_get_function_result(fn.oid);

    -- A signed-in caller is always recorded as themselves, never as an ID they send.
    SELECT format('private.%I(%s)', fn.proname, string_agg(
      CASE WHEN fn.proargnames[i] = 'p_actor_user_id' THEN 'COALESCE(auth.uid(), $' || i || ')' ELSE '$' || i END,
      ', ' ORDER BY i))
    INTO v_call
    FROM generate_series(1, fn.pronargs) AS i;

    v_guard := CASE WHEN fn.proname = 'assign_plan_to_organization'
      THEN 'public.auth_user_is_platform_admin_or_server()'
      ELSE 'public.auth_user_is_org_staff_or_server($1)' END;

    v_body := format(
      E'\nBEGIN\n  IF NOT %s THEN\n    RAISE EXCEPTION ''lifecycle:unauthorized'' USING ERRCODE = ''42501'';\n  END IF;\n  %s;\nEND;\n',
      v_guard,
      CASE WHEN fn.proretset THEN 'RETURN QUERY SELECT * FROM ' || v_call
           WHEN v_result = 'void' THEN 'PERFORM ' || v_call
           ELSE 'RETURN ' || v_call END);

    EXECUTE format('DROP FUNCTION IF EXISTS private.%I(%s)', fn.proname, v_types);
    EXECUTE format('ALTER FUNCTION public.%I(%s) SET SCHEMA private', fn.proname, v_types);
    EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, v_types);
    EXECUTE format(
      'CREATE FUNCTION public.%I(%s) RETURNS %s LANGUAGE plpgsql %s SECURITY DEFINER SET search_path = public AS %L',
      fn.proname, v_args, v_result,
      CASE fn.provolatile WHEN 's' THEN 'STABLE' WHEN 'i' THEN 'IMMUTABLE' ELSE 'VOLATILE' END, v_body);
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon', fn.proname, v_types);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated, service_role', fn.proname, v_types);
  END LOOP;
END $do$;

-- ---------------------------------------------------------------------------
-- 6) Internal functions can only be used by other database functions and the server
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef AND p.prokind = 'f'
      AND p.prorettype <> 'trigger'::regtype
      AND p.prosrc !~* 'auth\.uid|auth_user_|auth\.jwt|auth\.role'
      -- Called by the app for signed-in people.
      AND p.proname NOT IN (
        'contact_best_auto_apply_tag_discount', 'contact_is_active_full_time_employee',
        'is_approved_org_vendor', 'register_for_program', 'quote_program_registration'
      )
      -- Needed by an access rule, a view, a table rule or a function that runs as the caller.
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies pol
        WHERE concat_ws(' ', pol.qual, pol.with_check) ~ ('\m' || p.proname || '\(')
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_proc c JOIN pg_namespace cn ON cn.oid = c.pronamespace
        WHERE cn.nspname = 'public' AND NOT c.prosecdef AND c.prokind IN ('f', 'p')
          AND c.prosrc ~ ('\m' || p.proname || '\s*\(')
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_views v
        WHERE v.schemaname = 'public' AND v.definition ~ ('\m' || p.proname || '\(')
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = p.oid
          AND d.classid IN ('pg_constraint'::regclass, 'pg_attrdef'::regclass)
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn.signature);
  END LOOP;

  -- Fix the "function search path mutable" warning on functions that run with full access.
  FOR fn IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef AND p.prokind = 'f'
      AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%')
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, extensions', fn.signature);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- What is left to look at. Names and counts only, no records.
SELECT * FROM (
  SELECT 1 AS priority, 'Table still without row security' AS check_name, c.relname::text AS name, '' AS detail
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity

  UNION ALL
  SELECT 2, 'Rows not linked to an organization', x.name, x.n::text
  FROM (
    SELECT 'programs' AS name, count(*) AS n FROM public.programs WHERE organization_id IS NULL
    UNION ALL SELECT 'staff', count(*) FROM public.staff WHERE organization_id IS NULL
    UNION ALL SELECT 'vendors', count(*) FROM public.vendors WHERE organization_id IS NULL
    UNION ALL SELECT 'program_waitlist', count(*) FROM public.program_waitlist WHERE organization_id IS NULL
    UNION ALL SELECT 'program_schedule_items', count(*) FROM public.program_schedule_items WHERE organization_id IS NULL
    UNION ALL SELECT 'program_discounts', count(*) FROM public.program_discounts WHERE organization_id IS NULL
    UNION ALL SELECT 'program_expenses', count(*) FROM public.program_expenses WHERE organization_id IS NULL
    UNION ALL SELECT 'schedule_activities', count(*) FROM public.schedule_activities WHERE program_id IS NULL
    UNION ALL SELECT 'vendor_hub_booths', count(*) FROM public.vendor_hub_booths WHERE event_id IS NULL
    UNION ALL SELECT 'vendor_hub_booth_types', count(*) FROM public.vendor_hub_booth_types WHERE event_id IS NULL AND organization_id IS NULL
    UNION ALL SELECT 'vendor_hub_booth_assignments', count(*) FROM public.vendor_hub_booth_assignments WHERE event_id IS NULL
    UNION ALL SELECT 'vendor_hub_payments', count(*) FROM public.vendor_hub_payments WHERE event_id IS NULL
    UNION ALL SELECT 'vendor_hub_events', count(*) FROM public.vendor_hub_events WHERE organization_id IS NULL
  ) x
  WHERE x.n > 0

  UNION ALL
  SELECT 3, 'Function that changes these tables as the caller', p.proname::text, ''
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND NOT p.prosecdef AND p.prokind IN ('f', 'p')
    AND p.prosrc ~* '(update|insert\s+into|delete\s+from)\s+(only\s+)?(public\.)?(programs|program_waitlist|program_payment_plans|program_schedule_items|staff|vendors|vendor_hub_booths|vendor_hub_booth_types|vendor_hub_booth_assignments|vendor_hub_payments)\M'

  UNION ALL
  SELECT 4, 'Rule that treats every member as staff', pol.tablename || ' (' || pol.cmd || ')', pol.policyname::text
  FROM pg_policies pol
  WHERE pol.schemaname = 'public'
    AND concat_ws(' ', pol.qual, pol.with_check) ~ 'organization_members|is_org_staff|auth_user_is_active_org_member'
    AND concat_ws(' ', pol.qual, pol.with_check) !~ 'role'
    AND pol.tablename NOT IN ('organization_members')
) findings
ORDER BY priority, check_name, name;
