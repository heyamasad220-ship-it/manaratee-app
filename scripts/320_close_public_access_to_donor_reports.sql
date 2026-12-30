-- Security: stop people who are not signed in from reading donor reports and staff emails.
-- These functions run with full database access and do not check who is calling, so only
-- signed-in users and the server may call them. The app always calls them that way.
-- Changes permissions only. No data is changed. Safe to re-run.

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
      AND (p.proname LIKE 'donation\_%' OR p.proname = 'search_donor_giving_contact_ids')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', fn.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', fn.signature);
  END LOOP;

  -- A convenience list for the Supabase Table Editor. The app does not use it, and it shows
  -- staff emails without checking access. The Table Editor can still open it.
  IF to_regclass('public.organization_users') IS NOT NULL THEN
    REVOKE ALL ON public.organization_users FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- Should return no rows: anything listed can still be called without signing in.
SELECT p.oid::regprocedure::text AS still_open
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef
  AND p.prorettype <> 'trigger'::regtype
  AND (p.proname LIKE 'donation\_%' OR p.proname = 'search_donor_giving_contact_ids')
  AND has_function_privilege('anon', p.oid, 'EXECUTE');
