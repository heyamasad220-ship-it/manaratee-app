-- Read-only security check. Changes nothing and shows no donor data.
SELECT * FROM (
  SELECT 1 AS priority, 'Table without row security' AS problem, c.relname::text AS name,
    'visitors can read: ' || has_table_privilege('anon', c.oid, 'SELECT') AS detail
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity

  UNION ALL
  SELECT 1, 'View that skips row security', c.relname::text,
    'visitors: ' || has_table_privilege('anon', c.oid, 'SELECT')
      || ', signed-in users: ' || has_table_privilege('authenticated', c.oid, 'SELECT')
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND (c.relkind = 'm' OR (c.relkind = 'v' AND NOT EXISTS (
      SELECT 1 FROM unnest(coalesce(c.reloptions, '{}')) o
      WHERE lower(o) IN ('security_invoker=true', 'security_invoker=on', 'security_invoker=1'))))

  UNION ALL
  SELECT 2, 'Rule open to everyone', tablename || ' (' || cmd || ')',
    policyname || ' | roles: ' || array_to_string(roles, ', ')
  FROM pg_policies
  WHERE schemaname = 'public' AND (btrim(lower(qual)) = 'true' OR btrim(lower(with_check)) = 'true')

  UNION ALL
  SELECT 2, 'Function without a caller check', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
    'visitors: ' || has_function_privilege('anon', p.oid, 'EXECUTE')
      || ', signed-in users: ' || has_function_privilege('authenticated', p.oid, 'EXECUTE')
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef AND p.prorettype <> 'trigger'::regtype
    AND p.prosrc !~* 'auth\.uid|auth_user_|auth\.jwt|auth\.role'
    AND has_function_privilege('authenticated', p.oid, 'EXECUTE')

  UNION ALL
  SELECT 3, 'Access rule to review', tablename || ' (' || cmd || ')',
    policyname || ' | using: ' || coalesce(qual, '-') || ' | check: ' || coalesce(with_check, '-')
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename IN ('profiles', 'organization_members', 'organization_invites', 'platform_admins')

  UNION ALL
  SELECT 3, 'Protection on profile changes', t.tgname::text, p.proname::text
  FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
  WHERE t.tgrelid = to_regclass('public.profiles') AND NOT t.tgisinternal

  UNION ALL
  SELECT 4, 'Table with row security but no rules', c.relname::text, 'only the server can read it'
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relrowsecurity
    AND NOT EXISTS (SELECT 1 FROM pg_policy pol WHERE pol.polrelid = c.oid)
) findings
ORDER BY priority, problem, name;
