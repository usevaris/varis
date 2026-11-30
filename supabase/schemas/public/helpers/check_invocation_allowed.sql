-- The gate in front of the gateway. Read-only, unlocked, and cheap.
--
-- Runs BEFORE begin_invocation, so a call the owner cannot fund writes nothing
-- at all: no invocation row, no transaction row. That matters because
-- invocations are visible to the PROVIDER as well as the consumer, and a
-- consumer's funding problem has no business appearing in a provider's service
-- log or dragging down their success rate.
--
-- THIS DOES NOT REPLACE THE CHECK INSIDE hold_invocation_credits. This one
-- takes no lock, so it is check-then-act: two concurrent calls can both pass
-- here. The hold re-checks under `for update`, which is the authoritative
-- decision. This exists to reject the common case cheaply and without writing
-- rows, not to be correct under concurrency.
--
-- Returns a row rather than raising. A rejection here is an expected outcome
-- the gateway turns into a 402 or 403, not an error.
--
-- price_credits in the result is the charge, fee included, the same figure
-- hold_invocation_credits takes and discovery shows.
create or replace function public.check_invocation_allowed (
  arg_agent_id text,
  arg_service_id text
)
returns table (
  allowed boolean,
  reason text,
  price_credits integer,
  shortfall_credits integer
)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_owner_id text;
  let_price integer;
  let_available bigint;
  let_violation text;
begin
  select a.owner_id into let_owner_id
  from public.agents as a
  where a.id = arg_agent_id;

  if let_owner_id is null then
    raise exception 'agent_not_found' using errcode = 'P0002';
  end if;

  select s.price_credits into let_price
  from public.services as s
  where s.id = arg_service_id;

  if let_price is null then
    raise exception 'service_not_found' using errcode = 'P0002';
  end if;

  -- Free service. Nothing to check, nothing to fund.
  if let_price = 0 then
    return query select true, null::text, 0, 0;
    return;
  end if;

  -- What the hold will charge: the price plus the buyer fee. price_credits
  -- comes back as this figure, because it is what the caller must fund.
  let_price := let_price + private.buyer_fee_credits(let_price);

  let_violation := private.agent_spend_limit_violation(arg_agent_id, let_price);
  if let_violation is not null then
    return query select false, let_violation, let_price, 0;
    return;
  end if;

  select b.available_credits into let_available
  from public.balances as b
  where b.owner_id = let_owner_id;

  if coalesce(let_available, 0) < let_price then
    return query select
      false,
      'insufficient_funds',
      let_price,
      (let_price - coalesce(let_available, 0))::integer;
    return;
  end if;

  return query select true, null::text, let_price, 0;
end;
$$;

revoke all on function public.check_invocation_allowed (text, text) from public, anon, authenticated;
grant execute on function public.check_invocation_allowed (text, text) to service_role;

comment on function public.check_invocation_allowed is
  'Cheap unlocked gate before begin_invocation, so an unfundable call writes no rows. Not authoritative: hold_invocation_credits re-checks under lock.';