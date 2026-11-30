-- Settles a held invocation and pays the provider in the same statement.
--
-- Two rows must land together: the consumer's charge completing and the
-- provider's earning appearing. Splitting them across two calls means a crash
-- between them leaves a consumer charged for a call nobody was paid for.
--
-- A free invocation held nothing, so there is nothing to settle and no
-- earning: a provider earns zero on a call they priced at zero.
--
-- Called only by finish_invocation, which locks the invocation first and
-- never settles a row twice. service_role has no execute right.
create or replace function public.settle_invocation (
  arg_invocation_id text
)
returns table (invocation_transaction_id text, earning_transaction_id text)
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_hold public.transactions;
  let_provider_owner_id text;
  let_price integer;
  let_provider_fee integer;
  let_earning_id text;
begin
  select * into let_hold
  from public.transactions
  where invocation_id = arg_invocation_id
    and transaction_type = 'invocation';

  -- Free invocation, or one that never reached the ledger.
  if let_hold.id is null then
    return;
  end if;

  if let_hold.status <> 'hold' then
    raise exception 'invocation_not_held'
      using errcode = '23514',
            detail = format('The charge is already %s.', let_hold.status);
  end if;

  select i.provider_owner_id into let_provider_owner_id
  from public.invocations as i
  where i.id = arg_invocation_id;

  update public.transactions
  set status = 'settled', completed_at = now()
  where id = let_hold.id;

  -- The price comes off the HOLD, not from services.price_credits. Re-reading
  -- it would let a price change mid-flight make the consumer's charge and the
  -- provider's earning disagree.
  --
  -- The buyer paid price + buyer fee; the buyer fee stays on the invocation
  -- row, where the buyer paid it. The provider earns the price less the
  -- provider fee (private.provider_fee_credits), recorded on the earning:
  -- gross is the price, fee is Varis's share, credits is what they keep.
  let_price := let_hold.gross_credits - let_hold.fee_credits;
  let_provider_fee := private.provider_fee_credits(let_price);

  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, invocation_id, completed_at
  )
  values (
    let_provider_owner_id, 'earning', let_price - let_provider_fee, let_price,
    let_provider_fee, 'settled', arg_invocation_id, now()
  )
  returning id into let_earning_id;

  return query select let_hold.id, let_earning_id;
end;
$$;

revoke all on function public.settle_invocation (text) from public, anon, authenticated, service_role;

comment on function public.settle_invocation is
  'Settles the hold and writes the provider earning, the price less the provider fee, in one statement.';