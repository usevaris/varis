-- Hand-written. Do not generate this with declarative sync.
--
-- pg-delta does not emit grant or revoke statements. A grants file inside the
-- declarative path is silently ignored, which means create_agent stays callable
-- by any browser session and you find out from a test rather than an incident.
--
-- Second entry in the same category as the auth.users triggers. The rule:
--
--   Declarative schema path   tables, columns, constraints, indexes,
--                             functions, policies, in public and private
--   Hand-written migrations   grants, triggers on Supabase-owned schemas,
--                             reference data
--
-- To create this file properly:
--
--   supabase migration new function_grants
--
-- then paste the body below into the generated file and delete this one.
--
-- Re-run a version of this migration whenever a function signature changes.
-- Postgres grants execute to PUBLIC on every newly created function, so a
-- function that pg-delta drops and recreates comes back world-executable.

-- create_agent mints a bearer token and does not check membership, so the
-- caller has to. Revoking from anon and authenticated is what forces the call
-- to come from a route handler holding the secret key.
revoke all on function public.create_agent(text, text, uuid, integer, integer, text[])
  from public, anon, authenticated;

grant execute on function public.create_agent(text, text, uuid, integer, integer, text[])
  to service_role;

-- Nothing outside a route handler generates or hashes secrets.
revoke all on function private.generate_secret(text, integer)
  from public, anon, authenticated;

revoke all on function private.hash_secret(text)
  from public, anon, authenticated;

grant execute on function private.generate_secret(text, integer) to service_role;
grant execute on function private.hash_secret(text) to service_role;

-- Helpers called inside row-level security policies. Policies run as the
-- invoking role, so authenticated needs execute on these or every dashboard
-- read fails.
grant execute on function public.is_member(text) to authenticated;
grant execute on function public.is_agent_member(text) to authenticated;