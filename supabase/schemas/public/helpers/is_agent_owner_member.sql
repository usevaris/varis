-- is_agent_member: membership check one hop away.
--
-- agent_credentials and agent_categories do not carry an owner_id. They reach
-- it through agents. This resolves that hop so the policies stay one line each.
--
-- Denormalising owner_id onto those tables would save the hop but introduce
-- drift, and at MVP volumes the join costs nothing.
--
-- security definer for the same reason as is_member: it reads agents, and the
-- policy on agents would otherwise recurse.

create function public.is_agent_member(arg_agent_id text)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.agents a
    join public.members m on m.owner_id = a.owner_id
    where a.id = arg_agent_id
      and m.user_id = (select auth.uid())
  );
$$;

comment on function public.is_agent_member(text) is
  'Does the calling user belong to the owner of this agent? Called by agent RLS policies.';