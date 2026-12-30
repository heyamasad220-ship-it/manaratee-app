-- Security: close the ways someone could give themselves access, and shut signed-out visitors
-- out of tables and functions the app only uses for signed-in people or from the server.
-- Changes access only. No rows are added, changed or deleted. Safe to re-run.
-- All changes are applied together: if any step fails, nothing is changed.

BEGIN;

-- 1) People can no longer add themselves to an organization or change their own role.
--    Invitations, joining and user management already go through the server.
DROP POLICY IF EXISTS "users can insert their own membership" ON public.organization_members;
DROP POLICY IF EXISTS "users can update their own membership" ON public.organization_members;
DROP POLICY IF EXISTS "authenticated users can create organizations" ON public.organizations;

-- 2) People can still edit their own name and details, but not their platform admin flag or role,
--    and can only point their profile at an organization they already belong to.
CREATE OR REPLACE FUNCTION public.protect_profile_access_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- The server and the SQL Editor are not restricted.
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.is_platform_admin := false;
    IF NEW.role IS NOT NULL THEN
      NEW.role := 'viewer';
    END IF;
  ELSE
    NEW.is_platform_admin := OLD.is_platform_admin;
    NEW.role := OLD.role;
    IF NEW.organization_id IS NOT DISTINCT FROM OLD.organization_id THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.organization_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.organization_members om
    WHERE om.user_id = NEW.id
      AND om.organization_id = NEW.organization_id
  ) THEN
    IF TG_OP = 'INSERT' THEN
      NEW.organization_id := NULL;
    ELSE
      NEW.organization_id := OLD.organization_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_profile_access_fields ON public.profiles;
CREATE TRIGGER protect_profile_access_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_access_fields();

-- 3) Signed-out visitors lose direct access to these tables and views.
DO $$
DECLARE
  item text;
BEGIN
  FOREACH item IN ARRAY ARRAY[
    'age_groups', 'modules', 'organization_modules', 'plan_limits', 'plans', 'platform_settings',
    'pledge_import', 'program_expenses', 'program_extended_care', 'program_payment_plans',
    'program_waitlist', 'programs', 'schedule_activities', 'schedule_categories',
    'schedule_sessions', 'staff', 'staff_assignments', 'staff_background_checks',
    'staff_compliance', 'staff_departments', 'staff_documents', 'vendor_categories',
    'vendor_hub_booth_assignments', 'vendor_hub_booth_types', 'vendor_hub_booths',
    'vendor_hub_payments', 'vendor_hub_vendors', 'vendors', 'program_schedule_items',
    'my_sidebar_modules', 'organization_sidebar_modules'
  ]
  LOOP
    IF to_regclass('public.' || item) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', item);
    END IF;
  END LOOP;

  -- The app has no code that uses these, so only the server and SQL Editor keep access.
  FOREACH item IN ARRAY ARRAY[
    'pledge_import', 'platform_settings', 'plan_limits', 'staff_background_checks', 'staff_compliance'
  ]
  LOOP
    IF to_regclass('public.' || item) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', item);
      EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', item);
    END IF;
  END LOOP;
END $$;

-- 4) Signed-out visitors can no longer run functions that do not check who is calling.
--    Functions used inside access rules are left alone, because those rules need them.
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND p.prokind = 'f'
      AND p.prorettype <> 'trigger'::regtype
      AND p.prosrc !~* 'auth\.uid|auth_user_|auth\.jwt|auth\.role'
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies pol
        WHERE concat_ws(' ', pol.qual, pol.with_check) ~ ('\m' || p.proname || '\(')
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', fn.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', fn.signature);
  END LOOP;
END $$;

-- 5) Invitations can no longer be read by everyone. The app does not use this table.
DO $$
BEGIN
  IF to_regclass('public.organization_invites') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Anyone can view their own invite by token" ON public.organization_invites;
  END IF;
END $$;

COMMIT;

-- Everyone who has full access today. Check that you recognize every line.
SELECT 'Platform admin (all organizations)' AS access, coalesce(p.email, p.id::text) AS person, '' AS organization
FROM public.profiles p
WHERE p.is_platform_admin IS TRUE
   OR p.id IN (SELECT pa.user_id FROM public.platform_admins pa)
UNION ALL
SELECT 'Organization ' || om.role, coalesce(p.email, om.user_id::text), coalesce(o.name, om.organization_id::text)
FROM public.organization_members om
LEFT JOIN public.profiles p ON p.id = om.user_id
LEFT JOIN public.organizations o ON o.id = om.organization_id
WHERE om.role IN ('owner', 'super_admin', 'admin')
ORDER BY access DESC, organization, person;
