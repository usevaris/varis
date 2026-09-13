-- Function grants.
--
-- Separate file because pg-delta mis-parses a dollar-quoted function body when
-- another statement follows it in the same file.
--
-- WHAT pg-delta DOES AND DOES NOT EMIT
--
-- It emits grants, and it emits `revoke all ... from public`. It does NOT emit
-- a revoke aimed at a named role. Writing `from public, anon, authenticated`
-- here produces only the PUBLIC half.
--
-- That gap matters because Supabase's default privileges grant execute to anon
-- and authenticated explicitly when a function is created. Revoking the PUBLIC
-- pseudo-role leaves those explicit grants intact, so the function stays
-- callable from a browser session.
--
-- The named-role revokes therefore live in a hand-written migration. See
-- supabase/migrations/*_function_grants.sql. Re-run a version of that migration
-- whenever a function signature changes, because a function pg-delta drops and
-- recreates comes back with default privileges attached.

-- These two lines do work: they revoke the PUBLIC grant and add service_role.
revoke all on function public.create_agent(text, text, uuid, integer, integer, text[])
  from public;

grant execute on function public.create_agent(text, text, uuid, integer, integer, text[])
  to service_role;

revoke all on function private.generate_secret(text, integer) from public;
revoke all on function private.hash_secret(text) from public;

grant execute on function private.generate_secret(text, integer) to service_role;
grant execute on function private.hash_secret(text) to service_role;

-- Helpers called inside row-level security policies. Policies run as the
-- invoking role, so authenticated needs execute or every dashboard read fails.
grant execute on function public.is_member(text) to authenticated;
grant execute on function public.is_agent_member(text) to authenticated;