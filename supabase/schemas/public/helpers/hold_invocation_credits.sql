-- supabase/schemas/helpers/hold_invocation_credits.sql
--
-- Reserves credits for an accepted invocation: the price plus the buyer fee.
--
-- The buyer fee (private.buyer_fee_credits) is sized here, from the price
-- the invocation snapshotted, and written onto the hold with it. Settlement
-- reads both back off this row, so the charge and the price the provider is
-- paid from are fixed the moment the credits are committed, whatever happens
-- to the rate afterwards. The provider fee is sized when the earning is
-- written, in settle_invocation.
--
-- Called only by begin_invocation, in the same transaction as the insert, so
-- a raise here rolls the new invocation back with it. A free service writes
-- no row and returns null: nothing was committed, so there is nothing for the
-- ledger to explain. service_role has no execute right: the gateway can't
-- hold a second time.
--
-- THE AUTHORITATIVE CHECK. check_invocation_allowed already rejected the
-- common case without writing a row, but it holds no lock, so two concurrent
-- calls can both pass it. Everything below runs under a row lock on the
-- owner, which is what actually prevents a negative balance.
--
-- A raise here therefore means one of two things: a real race that the
-- pre-check could not catch, or the gateway skipped the pre-check. Both are
-- worth failing loudly for.
create or replace function public.hold_invocation_credits (
  arg_invocation_id text
)
returns text
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_invocation public.invocations;
  let_available bigint;
  let_fee integer;
  let_credits integer;
  let_violation text;
  let_transaction_id text;
begin
  select * into let_invocation
  from public.invocations
  where id = arg_invocation_id;

  if let_invocation.id is null then
    raise exception 'invocation_not_found' using errcode = 'P0002';
  end if;

  -- Free service. No commitment, no row.
  if let_invocation.price_credits = 0 then
    return null;
  end if;

  -- What the buyer pays. Limits and the balance are checked against this,
  -- never the bare price: a limit set to exactly the price cannot cover the
  -- fee.
  let_fee := private.buyer_fee_credits(let_invocation.price_credits);
  let_credits := let_invocation.price_credits + let_fee;

  -- THE LOCK. Serializes every credit-spending call for this owner.
  --
  -- Without it two concurrent invocations each read a balance that covers
  -- them, neither sees the other's hold, both pass, and the owner goes
  -- negative. Held until the surrounding transaction commits.
  --
  -- `for no key update`, not `for update`: the invocation's insert already
  -- holds the foreign key's share lock on this row, in this transaction and
  -- in every concurrent one. `for update` conflicts with that share lock, so
  -- two calls each waited for the other's and deadlocked. `for no key
  -- update` doesn't, yet still excludes another hold and the `for update`
  -- that grants, top-ups, and payouts take. begin_invocation takes this lock
  -- before its insert, so here it's normally held already.
  perform 1 from public.owners
  where id = let_invocation.agent_owner_id
  for no key update;

  let_violation := private.agent_spend_limit_violation(
    let_invocation.agent_id, let_credits
  );
  if let_violation is not null then
    raise exception using
      errcode = '22023',
      message = let_violation,
      detail = 'Re-checked under lock after the pre-check passed.';
  end if;

  select available_credits into let_available
  from public.balances
  where owner_id = let_invocation.agent_owner_id;

  if coalesce(let_available, 0) < let_credits then
    raise exception 'insufficient_funds'
      using errcode = '22023',
            detail = (let_credits - coalesce(let_available, 0))::text;
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, invocation_id, acting_agent_id, held_at
  )
  values (
    let_invocation.agent_owner_id, 'invocation', -let_credits, let_credits, let_fee,
    'hold', arg_invocation_id, let_invocation.agent_id, now()
  )
  returning id into let_transaction_id;

  return let_transaction_id;
end;
$$;

revoke all on function public.hold_invocation_credits (text) from public, anon, authenticated, service_role;

comment on function public.hold_invocation_credits is
  'Reserves price plus buyer fee under lock. Null for a free service. Raises insufficient_funds with the shortfall in DETAIL.';