-- is_member: the entire human authorization model.
--
-- Every row-level security policy calls this. When membership grows roles, you
-- change this function instead of every policy.
--
-- Three modifiers, each load-bearing:
--
--   stable            Postgres caches the result per statement instead of
--                     re-evaluating per row. On a transactions list that is one
--                     query rather than one per row.
--
--   security definer  Runs as the function owner, bypassing row-level security
--                     on members. Without it, the policy on members calls this
--                     function, which reads members, which triggers the policy
--                     again. Infinite recursion.
--
--   search_path       Named explicitly. Every reference below is also fully
--                     qualified, so a hijacked path changes nothing.
create function public.is_member(arg_owner_id text)
  returns boolean
  language sql
  stable
  security definer
  set search_path = public, auth
as $fn$
  select exists (
    select 1
    from public.members
    where user_id = (select auth.uid())
      and owner_id = arg_owner_id
  );
$fn$;

comment on function public.is_member(text) is 'Does the calling user belong to this owner? Called by every RLS policy.';

create function public.is_member(arg_owner_id text, arg_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.members m
    where m.owner_id = arg_owner_id
      and m.user_id = arg_user_id
  );
$$;

comment on function public.is_member(text, uuid) is 'Does the calling user belong to this owner? Called by service_role.';