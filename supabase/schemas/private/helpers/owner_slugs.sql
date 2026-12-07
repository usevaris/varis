-- Owner slug rules shared by owners_guard_slug and suggest_owner_slug.
--
-- is_reserved_owner_slug: slugs no ordinary owner may take.
--
-- An owner slug is the first half of `owner/name`, shown to agents and in
-- install commands, so a slug that reads as Varis itself, or as one of its
-- own paths, would let anyone pass a skill off as official or collide with a
-- URL Varis uses. Three groups:
--
--   brand      Varis's names and the words that imply an official source
--   product    what Varis sells and the surfaces it runs
--   paths      paths on usevaris.com and api.usevaris.com, today or likely
--              soon, and the usual reserved words of any web app
--
-- An owner with a platform admin member may take a reserved slug, which is
-- how Varis's own workspace publishes as usevaris (owners_guard_slug).
--
-- One place: owners_guard_slug enforces it, and suggest_owner_slug never
-- offers one. Adding a word is a function change and a sync; it never
-- touches an owner already holding that slug.
create or replace function private.is_reserved_owner_slug(arg_slug text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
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
$$;

comment on function private.is_reserved_owner_slug(text) is
  'True for slugs only an owner with a platform admin member may take: Varis''s brand, products, and paths.';

-- is_owner_slug_free: neither held by an owner nor reserved for Varis. Only
-- suggest_owner_slug asks; the unique constraint and owners_guard_slug are
-- what enforce it.
create or replace function private.is_owner_slug_free(arg_slug text)
returns boolean
language sql
stable
set search_path = public, private, pg_temp
as $$
  select not private.is_reserved_owner_slug(arg_slug)
    and not exists (select 1 from public.owners as o where o.slug = arg_slug);
$$;
