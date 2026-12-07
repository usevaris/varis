SET local check_function_bodies = off;

ALTER TABLE "public"."skill_version_installs"
  ADD COLUMN "usage_count" integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION private.is_reserved_owner_slug (
  arg_slug text
)
  RETURNS boolean
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select arg_slug = any (array[
    -- brand
    'usevaris', 'varis', 'varis-hq', 'varishq', 'ojehs', 'official', 'verified',
    'staff', 'team', 'support', 'security', 'trust', 'abuse', 'legal',
    'billing', 'payments', 'payouts', 'press', 'status',
    -- product
    'skills', 'skill', 'services', 'service', 'agents', 'agent', 'mcp',
    'marketplace', 'market', 'store', 'registry', 'gateway', 'invoke',
    'invocations', 'credits', 'earnings', 'sdk', 'cli', 'api',
    -- paths and web app words
    'a', 'about', 'account', 'accounts', 'admin', 'administrator', 'app',
    'apps', 'assets', 'auth', 'authorisation', 'authorization', 'blog', 'bundles',
    'callback', 'careers', 'changelog', 'contact', 'dashboard', 'developer',
    'developers', 'docs', 'download', 'downloads', 'explore', 'fund', 'help',
    'home', 'jobs', 'login', 'logout', 'me', 'new', 'null', 'oauth', 'owner',
    'owners', 'pricing', 'privacy', 'research', 'root', 'search', 'settings',
    'sign-in', 'sign-out', 'sign-up', 'signin', 'signout', 'signup',
    'static', 'system', 'terms', 'transactions', 'undefined', 'user', 'users',
    'v1', 'v2', 'webhooks', 'workspace', 'workspaces', 'www'
  ]);
$function$;

CREATE OR REPLACE FUNCTION public.record_skill_check_in (
  arg_fingerprint text
)
  RETURNS void
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  update public.skill_version_installs as svi
  set usage_count = svi.usage_count + 1
  where svi.id = (
    select newest.id
    from public.skill_version_installs as newest
    where newest.fingerprint = arg_fingerprint
    order by newest.delivered_at desc
    limit 1
  );
$function$;

ALTER TABLE "public"."skill_version_installs"
  ADD CONSTRAINT "skill_version_installs_usage_count_non_negative" CHECK ((usage_count >= 0));

REVOKE ALL ON FUNCTION "public"."record_skill_check_in"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."record_skill_check_in"(text) TO "postgres", "service_role";
