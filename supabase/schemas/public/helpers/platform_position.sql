-- What Varis holds, what it owes, and what it may take.
--
-- Called by the reconciliation job (M4) with the platform's Stripe balance,
-- and by the Stripe webhook for payouts to the Ojehs bank. service_role only:
-- these are platform-wide figures with no owner to check membership against.

-- Records one payout event to the platform's bank account. Idempotent: the
-- same payout and kind twice records once. Returns true when this call wrote
-- the row.
create or replace function public.record_platform_payout (
  arg_stripe_payout_id text,
  arg_kind text,
  arg_amount_cents bigint,
  arg_occurred_at timestamptz
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_inserted integer;
begin
  insert into private.platform_withdrawals (
    stripe_payout_id, kind, amount_cents, occurred_at
  )
  values (arg_stripe_payout_id, arg_kind, arg_amount_cents, arg_occurred_at)
  on conflict (stripe_payout_id, kind) do nothing;

  get diagnostics let_inserted = row_count;
  return let_inserted > 0;
end;
$$;

-- The platform's position, in US cents.
--
--   customer_credits   credits owners hold, unspent
--   provider_earnings  earnings providers have accrued, not yet paid out
--   liabilities        the two together: money in Stripe that isn't Varis's
--   equity             the Stripe balance less liabilities; below zero means
--                      money owed to someone is missing
--   fees_earned        every fee on a settled row, less the fees reversals
--                      returned: buyer fees on invocations, payout fees, and
--                      the provider fee on earnings from the old model
--   withdrawn          what has already gone to the Ojehs bank account
--   withdrawable       what may go next: unwithdrawn fees, but never more than
--                      equity, and never below zero
--
-- Stripe's processing fees and signup grants need no entries: the first
-- shrinks the Stripe balance, the second adds credits nobody paid for, and
-- both show up as lower equity.
--
-- EVERY ROUNDING FAVOURS THE CUSTOMER AND THE PROVIDER. Credits are 1/100 of
-- a cent, so converting can't be exact: liabilities round up, fees round
-- down. Balances are the settled figures, which leave out open holds: a held
-- credit is still owed, to the customer if the call fails or to the provider
-- and Varis if it settles.
create or replace function public.platform_position (
  arg_stripe_balance_cents bigint
)
returns table (
  customer_credits_cents bigint,
  provider_earnings_cents bigint,
  liabilities_cents bigint,
  equity_cents bigint,
  fees_earned_cents bigint,
  withdrawn_cents bigint,
  withdrawable_cents bigint
)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_customer_credits bigint;
  let_provider_earnings bigint;
  let_fee_credits bigint;
  let_customer_cents bigint;
  let_provider_cents bigint;
  let_fees_cents bigint;
  let_withdrawn_cents bigint;
  let_equity_cents bigint;
begin
  select
    coalesce(sum(greatest(b.settled_credits, 0)), 0),
    coalesce(sum(greatest(b.settled_earnings, 0)), 0)
  into let_customer_credits, let_provider_earnings
  from public.balances as b;

  -- A reversal carries its parent's fee negated, so a refunded call or an
  -- undone payout nets its fee out of this sum by plain addition. Holds and
  -- failed rows are no one's money yet, so only settled rows count.
  select coalesce(sum(t.fee_credits), 0)
  into let_fee_credits
  from public.transactions as t
  where t.status = 'settled'
    and t.fee_credits is not null;

  -- Paid, unless the bank sent it back.
  select coalesce(sum(w.amount_cents), 0)
  into let_withdrawn_cents
  from private.platform_withdrawals as w
  where w.kind = 'paid'
    and not exists (
      select 1
      from private.platform_withdrawals as f
      where f.kind = 'failed'
        and f.stripe_payout_id = w.stripe_payout_id
    );

  -- 100 credits per cent. Up for what is owed, down for what is earned.
  let_customer_cents := (let_customer_credits + 99) / 100;
  let_provider_cents := (let_provider_earnings + 99) / 100;
  let_fees_cents := let_fee_credits / 100;
  let_equity_cents := arg_stripe_balance_cents
    - let_customer_cents - let_provider_cents;

  return query select
    let_customer_cents,
    let_provider_cents,
    let_customer_cents + let_provider_cents,
    let_equity_cents,
    let_fees_cents,
    let_withdrawn_cents,
    greatest(0, least(let_fees_cents - let_withdrawn_cents, let_equity_cents));
end;
$$;

revoke all on function public.record_platform_payout (text, text, bigint, timestamptz) from public, anon, authenticated;
revoke all on function public.platform_position (bigint) from public, anon, authenticated;

grant execute on function public.record_platform_payout (text, text, bigint, timestamptz) to service_role;
grant execute on function public.platform_position (bigint) to service_role;
