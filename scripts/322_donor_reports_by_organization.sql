-- Security: a signed-in person can only open donor reports for an organization where they work
-- and have donation access. The reports themselves are unchanged.
-- Each report moves to a private area, and a version with an access check takes its place.
-- No data is changed. Safe to re-run. If any step fails, nothing is changed.
--
-- Important: re-run this script after any script that recreates a donation_* report function,
-- because recreating one removes its access check.

BEGIN;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

-- Mirrors the app: owners and Super Admins, or anyone whose role has a donations permission.
-- The donor contact list also accepts contacts permissions.
CREATE OR REPLACE FUNCTION public.auth_user_can_open_donor_reports(
  p_org_id uuid,
  p_allow_contacts boolean DEFAULT false
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members om
    WHERE om.user_id = auth.uid()
      AND om.organization_id = p_org_id
      AND COALESCE(om.status, 'active') = 'active'
      AND (
        om.role IN ('owner', 'super_admin')
        OR EXISTS (
          SELECT 1
          FROM public.role_permissions rp
          WHERE rp.organization_id = om.organization_id
            AND rp.role_id = om.role_id
            AND rp.enabled IS TRUE
            AND (
              rp.permission_key LIKE 'donations.%'
              OR (p_allow_contacts AND rp.permission_key LIKE 'contacts.%')
            )
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.auth_user_can_open_donor_reports(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auth_user_can_open_donor_reports(uuid, boolean) TO authenticated, service_role;

DO $do$
DECLARE
  fn record;
  v_arg_types text;
  v_args text;
  v_result text;
  v_call text;
  v_body text;
BEGIN
  FOR fn IN
    SELECT p.oid, p.proname, p.pronargs, p.proretset
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND p.prokind = 'f'
      AND p.prorettype <> 'trigger'::regtype
      AND p.proargnames[1] = 'p_org_id'
      AND (p.proname LIKE 'donation\_%' OR p.proname = 'search_donor_giving_contact_ids')
      AND p.prosrc !~ 'auth_user_can_open_donor_reports'
  LOOP
    v_arg_types := pg_get_function_identity_arguments(fn.oid);
    v_args := pg_get_function_arguments(fn.oid);
    v_result := pg_get_function_result(fn.oid);
    SELECT format('private.%I(%s)', fn.proname, string_agg('$' || i, ', ' ORDER BY i))
    INTO v_call
    FROM generate_series(1, fn.pronargs) AS i;

    v_body := format(
      E'\nBEGIN\n'
      '  -- No signed-in user means the server is calling (visitors cannot run this function).\n'
      '  IF auth.uid() IS NOT NULL\n'
      '     AND NOT public.auth_user_can_open_donor_reports($1, %s) THEN\n'
      '    RAISE EXCEPTION ''Not authorized to view donor reports for this organization''\n'
      '      USING ERRCODE = ''42501'';\n'
      '  END IF;\n'
      '  %s;\n'
      'END;\n',
      (fn.proname = 'search_donor_giving_contact_ids')::text,
      CASE WHEN fn.proretset
        THEN 'RETURN QUERY SELECT * FROM ' || v_call
        ELSE 'RETURN ' || v_call
      END
    );

    EXECUTE format('DROP FUNCTION IF EXISTS private.%I(%s)', fn.proname, v_arg_types);
    EXECUTE format('ALTER FUNCTION public.%I(%s) SET SCHEMA private', fn.proname, v_arg_types);
    EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, v_arg_types);
    EXECUTE format(
      'CREATE FUNCTION public.%I(%s) RETURNS %s LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS %L',
      fn.proname, v_args, v_result, v_body
    );
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon', fn.proname, v_arg_types);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated, service_role', fn.proname, v_arg_types);
  END LOOP;
END $do$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- Table layouts needed for the next script. Shows column names only, no records.
SELECT c.table_name,
  bool_or(c.column_name = 'organization_id') AS has_organization,
  string_agg(c.column_name, ', ' ORDER BY c.ordinal_position) AS columns
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name IN (
    'age_groups', 'modules', 'organization_modules', 'plans', 'program_expenses',
    'program_extended_care', 'program_payment_plans', 'program_waitlist', 'programs',
    'schedule_activities', 'schedule_categories', 'schedule_sessions', 'staff',
    'staff_assignments', 'staff_departments', 'staff_documents', 'vendor_categories',
    'vendor_hub_booth_assignments', 'vendor_hub_booth_types', 'vendor_hub_booths',
    'vendor_hub_payments', 'vendor_hub_vendors', 'vendors', 'program_schedule_items',
    'program_discounts', 'payment_import_batches', 'module_discount_rules'
  )
GROUP BY c.table_name
ORDER BY c.table_name;
