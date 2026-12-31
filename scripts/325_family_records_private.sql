-- Security: applications, enrollments, family records, rentals, tickets, volunteers and event records
-- become staff-only, and each parent, customer, vendor or teacher keeps access to their own.
-- Changes access only. No rows are added, changed or deleted. Safe to re-run.
-- If any step fails, nothing is changed.
-- Run after 324_members_are_not_staff.sql, and only after the matching app changes are live.

BEGIN;
SET LOCAL search_path = public;

-- ---------------------------------------------------------------------------
-- 1) Older rules: "any member" becomes "staff"
-- ---------------------------------------------------------------------------
DO $do$
DECLARE
  v_tables constant text[] := ARRAY[
    'application_documents', 'application_history', 'applications', 'childcare_events',
    'childcare_registrations', 'contact_activities', 'discount_codes', 'event_ticket_types',
    'internal_event_venues', 'internal_events', 'memberships', 'operational_briefs', 'people',
    'person_relationships', 'person_tags', 'program_applications', 'program_attendance',
    'program_charge_lines', 'program_charge_schedule', 'program_charges', 'program_checkouts',
    'program_enrollments', 'program_payment_allocations', 'program_registration_session_access',
    'rental_contracts', 'rental_payments', 'rental_reservations', 'rental_selected_addons',
    'resource_reservations', 'service_participations', 'ticket_orders', 'tickets',
    'vendor_hub_announcements', 'vendor_hub_participant_status', 'venue_rentals',
    'volunteer_history', 'volunteer_sign_ups', 'volunteers', 'workforce_credentials'
  ];
  pol record;
  v_roles text;
BEGIN
  FOR pol IN
    SELECT p.*,
      regexp_replace(p.qual, '\morganization_members\M', 'staff_memberships', 'g') AS new_using,
      regexp_replace(p.with_check, '\morganization_members\M', 'staff_memberships', 'g') AS new_check
    FROM pg_policies p
    WHERE p.schemaname = 'public'
      AND p.tablename = ANY (v_tables)
      AND concat_ws(' ', p.qual, p.with_check) ~ '\morganization_members\M'
      AND concat_ws(' ', p.qual, p.with_check) !~ 'role'
  LOOP
    SELECT string_agg(CASE WHEN r = 'public' THEN 'authenticated' ELSE quote_ident(r) END, ', ')
    INTO v_roles FROM unnest(pol.roles) AS r;

    EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, pol.tablename);
    EXECUTE format('CREATE POLICY %I ON public.%I AS %s FOR %s TO %s%s%s',
      pol.policyname, pol.tablename, pol.permissive, pol.cmd, v_roles,
      CASE WHEN pol.new_using IS NOT NULL THEN ' USING (' || pol.new_using || ')' ELSE '' END,
      CASE WHEN pol.new_check IS NOT NULL THEN ' WITH CHECK (' || pol.new_check || ')' ELSE '' END);
  END LOOP;
END $do$;

-- ---------------------------------------------------------------------------
-- 2) Who is family
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.auth_user_person_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT c.person_id FROM public.contacts c
  WHERE c.auth_user_id = auth.uid() AND c.person_id IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.auth_user_family_person_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.auth_user_person_ids()
  UNION
  SELECT pr.related_person_id FROM public.person_relationships pr
  WHERE pr.person_id IN (SELECT public.auth_user_person_ids());
$$;

CREATE OR REPLACE FUNCTION public.auth_user_requested_event_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT e.id FROM public.internal_events e WHERE e.created_by = auth.uid(); $$;

DO $$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'auth_user_person_ids()', 'auth_user_family_person_ids()', 'auth_user_requested_event_ids()'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', fn);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 3) Each person keeps their own records
-- ---------------------------------------------------------------------------

-- Family. Adding and removing family members goes through the server.
DROP POLICY IF EXISTS "People view own family" ON public.people;
CREATE POLICY "People view own family" ON public.people FOR SELECT TO authenticated
  USING (id IN (SELECT public.auth_user_family_person_ids()));

DROP POLICY IF EXISTS "People view own family links" ON public.person_relationships;
CREATE POLICY "People view own family links" ON public.person_relationships FOR SELECT TO authenticated
  USING (person_id IN (SELECT public.auth_user_person_ids()));

DROP POLICY IF EXISTS "People view own family tags" ON public.person_tags;
CREATE POLICY "People view own family tags" ON public.person_tags FOR SELECT TO authenticated
  USING (person_id IN (SELECT public.auth_user_family_person_ids()));

-- Volunteer, childcare and vendor applications: submit and follow, never approve.
DROP POLICY IF EXISTS "People view own applications" ON public.applications;
CREATE POLICY "People view own applications" ON public.applications FOR SELECT TO authenticated
  USING (contact_id IN (SELECT public.auth_user_contact_ids()));

DROP POLICY IF EXISTS "People submit own applications" ON public.applications;
CREATE POLICY "People submit own applications" ON public.applications FOR INSERT TO authenticated
  WITH CHECK (
    contact_id IN (SELECT public.auth_user_contact_ids())
    AND organization_id IN (SELECT public.auth_user_org_ids())
    AND status IN ('draft', 'submitted', 'pending_review')
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

-- Vendors edit their profile through the server. This rule let them change their own status.
DROP POLICY IF EXISTS "Vendors can update own vendor applications" ON public.applications;

DROP POLICY IF EXISTS "People record own application submission" ON public.application_history;
CREATE POLICY "People record own application submission" ON public.application_history FOR INSERT TO authenticated
  WITH CHECK (
    performed_by = auth.uid()
    AND previous_status IS NULL
    AND new_status IN ('draft', 'submitted', 'pending_review')
    AND application_id IN (
      SELECT a.id FROM public.applications a
      WHERE a.contact_id IN (SELECT public.auth_user_contact_ids())
    )
  );

-- Program applications: the old rule also let families approve their own.
DROP POLICY IF EXISTS "Customers manage own program applications" ON public.program_applications;
DROP POLICY IF EXISTS "Families view own program applications" ON public.program_applications;
CREATE POLICY "Families view own program applications" ON public.program_applications FOR SELECT TO authenticated
  USING (
    registrant_contact_id IN (SELECT public.auth_user_contact_ids())
    OR participant_contact_id IN (SELECT public.auth_user_contact_ids())
  );
DROP POLICY IF EXISTS "Families submit own program applications" ON public.program_applications;
CREATE POLICY "Families submit own program applications" ON public.program_applications FOR INSERT TO authenticated
  WITH CHECK (
    registrant_contact_id IN (SELECT public.auth_user_contact_ids())
    AND organization_id IN (SELECT public.auth_user_org_ids())
    AND status = 'submitted'
    AND enrollment_id IS NULL
    AND approved_offering_id IS NULL
    AND evaluated_at IS NULL
    AND evaluated_by_user_id IS NULL
  );

-- Teachers see the students in classes they are assigned to.
DROP POLICY IF EXISTS "Assigned staff view offering enrollments" ON public.program_enrollments;
CREATE POLICY "Assigned staff view offering enrollments" ON public.program_enrollments FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1
    FROM public.program_staff_assignments psa
    WHERE psa.contact_id IN (SELECT public.auth_user_identity_contact_ids())
      AND psa.offering_id = program_enrollments.offering_id
      AND psa.organization_id = program_enrollments.organization_id
      AND psa.is_active = true
  ));

DROP POLICY IF EXISTS "Volunteers view own record" ON public.volunteers;
CREATE POLICY "Volunteers view own record" ON public.volunteers FOR SELECT TO authenticated
  USING (contact_id IN (SELECT public.auth_user_contact_ids()));

-- Rentals: customers request, staff approve.
DROP POLICY IF EXISTS "Customers insert own venue rentals" ON public.venue_rentals;
CREATE POLICY "Customers insert own venue rentals" ON public.venue_rentals FOR INSERT TO authenticated
  WITH CHECK (
    customer_user_id = auth.uid()
    AND status = 'submitted'
    AND organization_id IN (SELECT public.auth_user_org_ids())
  );

-- Events: employees see the events they requested and set their ticket types.
DROP POLICY IF EXISTS "People view events they requested" ON public.internal_events;
CREATE POLICY "People view events they requested" ON public.internal_events FOR SELECT TO authenticated
  USING (created_by = auth.uid());

DROP POLICY IF EXISTS "People view venues of events they requested" ON public.internal_event_venues;
CREATE POLICY "People view venues of events they requested" ON public.internal_event_venues FOR SELECT TO authenticated
  USING (internal_event_id IN (SELECT public.auth_user_requested_event_ids()));

DROP POLICY IF EXISTS "People manage ticket types of events they requested" ON public.event_ticket_types;
CREATE POLICY "People manage ticket types of events they requested" ON public.event_ticket_types FOR ALL TO authenticated
  USING (internal_event_id IN (SELECT public.auth_user_requested_event_ids()))
  WITH CHECK (
    internal_event_id IN (SELECT public.auth_user_requested_event_ids())
    AND organization_id IN (SELECT public.auth_user_org_ids())
  );

DROP POLICY IF EXISTS "People view ticket types in own organization" ON public.event_ticket_types;
CREATE POLICY "People view ticket types in own organization" ON public.event_ticket_types FOR SELECT TO authenticated
  USING (organization_id IN (SELECT public.auth_user_org_ids()));

-- ---------------------------------------------------------------------------
-- 4) People can edit their own contact details, but not who the record belongs to
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_contact_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;
  IF public.auth_user_can_manage_contacts(OLD.organization_id) THEN
    RETURN NEW;
  END IF;
  NEW.organization_id := OLD.organization_id;
  NEW.person_id := OLD.person_id;
  NEW.auth_user_id := OLD.auth_user_id;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_contact_identity ON public.contacts;
CREATE TRIGGER protect_contact_identity
  BEFORE UPDATE ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.protect_contact_identity();

NOTIFY pgrst, 'reload schema';

COMMIT;

-- What is left. "All clear" means none of these problems remain.
WITH findings AS (
  SELECT 'Table without row security' AS problem, c.relname::text AS name, '' AS detail
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
  UNION ALL
  SELECT 'View that skips row security', c.relname::text, ''
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'v' AND NOT EXISTS (
    SELECT 1 FROM unnest(COALESCE(c.reloptions, '{}')) o
    WHERE lower(o) IN ('security_invoker=true', 'security_invoker=on', 'security_invoker=1'))
  UNION ALL
  SELECT 'Any member can change records', p.tablename || ' (' || p.cmd || ')', p.policyname::text
  FROM pg_policies p
  WHERE p.schemaname = 'public' AND p.cmd <> 'SELECT'
    AND p.tablename NOT IN ('organization_members', 'venue_bookings')
    AND concat_ws(' ', p.qual, p.with_check) ~ '\m(organization_members|auth_user_is_active_org_member)\M'
    AND concat_ws(' ', p.qual, p.with_check) !~ 'role'
  UNION ALL
  SELECT 'Anyone signed in can change records', p.tablename || ' (' || p.cmd || ')', p.policyname::text
  FROM pg_policies p
  WHERE p.schemaname = 'public' AND p.cmd <> 'SELECT'
    AND (btrim(lower(p.qual)) = 'true' OR btrim(lower(p.with_check)) = 'true')
  UNION ALL
  SELECT 'Visitors can run a full-access function', p.proname::text, ''
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef AND p.prorettype <> 'trigger'::regtype
    AND p.prosrc !~* 'auth\.uid|auth_user_|auth\.jwt|auth\.role'
    AND has_function_privilege('anon', p.oid, 'EXECUTE')
)
SELECT * FROM findings
UNION ALL
SELECT 'All clear', '', '' WHERE NOT EXISTS (SELECT 1 FROM findings)
ORDER BY 1, 2;
