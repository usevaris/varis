-- supabase/tests/function_privileges_test.sql
--
-- Which security definer functions in public a browser can call through
-- /rest/v1/rpc. Covers every such function at once, so a new one that forgets
-- its revokes fails here (R2, from the Supabase security advisor).
--
-- anon: none. authenticated: only the helpers row-level security policies
-- call, which run as the invoking role.

begin;
select plan(3);

select is(
  (select coalesce(array_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text), '{}')
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prosecdef
     and has_function_privilege('anon', p.oid, 'execute')),
  '{}'::text[],
  'anon can call no security definer function'
);

select is(
  (select coalesce(array_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text), '{}')
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prosecdef
     and has_function_privilege('authenticated', p.oid, 'execute')),
  array['is_agent_member(text)', 'is_member(text)'],
  'authenticated can call only the policy helpers'
);

select ok(
  not has_function_privilege('authenticated', 'public.is_member(text, uuid)', 'execute'),
  'no browser can ask whether another user belongs to an owner'
);

select * from finish();
rollback;
