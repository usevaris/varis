-- Returns the violated limit's code, or null when the call is within limits.
--
-- Returns rather than raises because it now has two callers wanting opposite
-- things. The pre-check treats a violation as an expected outcome to report to
-- the caller; the hold treats it as a should-never-happen backstop and raises.
-- A function that raised would force the pre-check into an exception block to
-- read its own control flow.
--
-- Limits are policy checks against a shared pool, never partitions of it. The
-- balance lives on the owner; the limit lives on the agent. Two agents with a
-- 500-credit daily limit each do not reserve 1000 credits between them.
--
-- A null limit means no limit, so every check below is written to pass on
-- null.
--
-- CONFIRM THE COLUMN NAMES on public.agents before applying. If they differ,
-- this is the only function to fix.
create or replace function private.agent_spend_limit_violation (
  arg_agent_id text,
  arg_credits integer
)
returns text
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  let_agent public.agents;
  let_spent_today bigint;
begin
  select * into let_agent from public.agents where id = arg_agent_id;

  if let_agent.id is null then
    raise exception 'agent_not_found' using errcode = 'P0002';
  end if;

  if let_agent.per_call_credit_limit is not null
    and arg_credits > let_agent.per_call_credit_limit
  then
    return 'per_call_limit_exceeded';
  end if;

  if let_agent.daily_credit_limit is not null then
    -- Counts holds as well as settled spend. Credits promised to a call still
    -- in flight are not available to promise again, and a daily limit that
    -- only counted completed calls could be blown by concurrency alone.
    --
    -- Failed rows drop out, so a day of provider outages does not consume the
    -- agent's budget.
    --
    -- date_trunc uses the database timezone, which is UTC. An owner in Lagos
    -- sees their day roll over at 1am local. Worth stating in the docs rather
    -- than solving.
    --
    -- Every spending row names its agent (acting_agent_id), so calls and
    -- skill charges (Q13), and whatever comes next, are one sum.
    select coalesce(-sum(t.credits), 0) into let_spent_today
    from public.transactions as t
    where t.acting_agent_id = arg_agent_id
      and t.status in ('hold', 'settled')
      and t.created_at >= date_trunc('day', now());

    if let_spent_today + arg_credits > let_agent.daily_credit_limit then
      return 'daily_limit_exceeded';
    end if;
  end if;

  return null;
end;
$$;

comment on function private.agent_spend_limit_violation is
  'Null when the call is within the agent''s limits, otherwise the violated limit''s code.';