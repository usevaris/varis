-- Provider payouts: the monthly transfer of earnings to each provider's
-- connected account (Phase T).
--
-- One payout row per owner per month, in transactions. It is written on hold
-- BEFORE Stripe is called, so a crash between the two leaves a record the
-- next run finds; it settles with the transfer's ID, or fails with a reason.
-- A failed payout drops out of every balance, so its earnings are simply
-- transferable again next month. Nothing is ever deleted or edited back.
--
-- The rules live in the caller's constants (lib/payments/payout-rules.ts):
-- the hold period becomes arg_cutoff, the minimum becomes
-- arg_minimum_credits, and the payout fee becomes arg_fee_flat_credits and
-- arg_fee_percent. This file never inlines any of them.
--
-- A payout row records three amounts: gross_credits is the earnings it
-- takes, fee_credits the payout fee, and the transfer is gross less fee,
-- always whole cents because Stripe moves nothing smaller.
-- credits is the gross, negated, because the whole gross leaves earnings;
-- the fee stays with Varis. Every figure these functions return as
-- payout_credits is the transfer, what Stripe moves.
--
-- service_role only. The transfer job has no user, and these are
-- platform-wide figures.

-- What an owner may be paid as of a cutoff, in credits, rounded down to whole
-- cents. Owners with no earnings activity are absent; every owner present
-- has a figure of zero or more.
--
-- Transferable is everything on the earnings side that is old enough:
--   + earnings settled at or before the cutoff
--   + their reversals, whenever the reversal happened: a refund issued
--     yesterday still stops an old earning from being paid
--   - every payout held or settled, of any age, so earnings a payout covered
--     are never counted twice
--   - earnings converted to credits (transfer_out)
--   + reversals of either of those
-- A failed payout counts for nothing, which returns its earnings.
--
-- No payout points at the earnings it covered; it doesn't need to. Payouts
-- only ever take what was old enough, so subtracting them all from
-- everything old enough is exact. A reversal after a payout can push the sum
-- below zero; that shortfall stays in the sum and nets against the next
-- earnings, and the figure reported is zero.
--
-- The sub-cent remainder stays behind: Stripe moves whole cents, and a fee on
-- a cheap call lands between them.
create or replace function private.transferable_credits (
  arg_cutoff timestamptz,
  arg_owner_id text default null
)
returns table (owner_id text, credits bigint)
language sql
stable
set search_path = public, pg_temp
as $$
  select
    t.owner_id,
    (greatest(0, sum(t.credits)) / 100 * 100)::bigint
  from public.transactions as t
  left join public.transactions as p
    on p.id = t.parent_transaction_id
  where (arg_owner_id is null or t.owner_id = arg_owner_id)
    and (
      (t.transaction_type in ('earning', 'skill_earning')
        and t.status = 'settled'
        and t.completed_at <= arg_cutoff)
      or (t.transaction_type = 'payout'
        and t.status in ('hold', 'settled'))
      or (t.transaction_type = 'transfer_out'
        and t.status = 'settled')
      or (t.transaction_type = 'reversal'
        and (
          (p.transaction_type in ('earning', 'skill_earning') and p.completed_at <= arg_cutoff)
          or p.transaction_type in ('payout', 'transfer_out')
        ))
    )
  group by t.owner_id;
$$;

-- Every owner with something to transfer as of the cutoff, and what the job
-- needs to decide whether to pay them. Eligibility is the caller's: it knows
-- the minimum and the supported countries.
create or replace function public.transferable_earnings (
  arg_cutoff timestamptz
)
returns table (
  owner_id text,
  transferable_credits bigint,
  stripe_account_id text,
  payouts_status text,
  payout_country text
)
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select
    tc.owner_id,
    tc.credits,
    c.stripe_account_id,
    coalesce(c.payouts_status, 'not_started'),
    c.payout_country
  from private.transferable_credits(arg_cutoff) as tc
  left join private.owner_configs as c
    on c.owner_id = tc.owner_id
  where tc.credits > 0
  order by tc.owner_id;
$$;

-- Every payout still on hold, of any month, with the account it pays and
-- the amount to transfer, fee already taken. A run
-- that crashed between recording a payout and settling it leaves one here,
-- and transferable_earnings no longer lists that owner, because the held
-- payout already covers their earnings. The next run retries these first,
-- with the same key.
create or replace function public.held_payouts ()
returns table (
  payout_id text,
  owner_id text,
  payout_credits bigint,
  payout_key text,
  payout_period date,
  stripe_account_id text
)
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select
    t.id,
    t.owner_id,
    (-t.credits - coalesce(t.fee_credits, 0))::bigint,
    t.idempotency_key,
    t.payout_period,
    c.stripe_account_id
  from public.transactions as t
  left join private.owner_configs as c
    on c.owner_id = t.owner_id
  where t.transaction_type = 'payout'
    and t.status = 'hold'
  order by t.created_at;
$$;

-- Records the month's payout for one owner, on hold, before any money moves.
--
-- Idempotent per owner per month on payout:<owner_id>:<YYYY-MM>. If the row
-- exists, whatever its status, it comes back with created = false and
-- nothing is written: a rerun after a crash finds the held payout and
-- retries its transfer with the same key; a failed one waits for next month.
--
-- Otherwise it computes the amount itself, under the owner's lock, rather
-- than trusting the caller's figure, and returns no row when that is below
-- the minimum. The minimum applies to the gross, before the fee. An owner
-- without a verified account raises: the job checks that first, so reaching
-- here means a bug.
--
-- The fee is arg_fee_flat_credits plus arg_fee_percent of the gross, in
-- credits, rounded down to the whole credit. Stripe moves only whole cents,
-- so the transfer is what remains rounded down to the cent, and the payout
-- takes only the transfer and the fee. The sub-cent remainder never leaves
-- earnings; it carries over to the provider's next payout.
create or replace function public.record_payout (
  arg_owner_id text,
  arg_period date,
  arg_cutoff timestamptz,
  arg_minimum_credits bigint,
  arg_fee_flat_credits bigint,
  arg_fee_percent integer
)
returns table (
  payout_id text,
  payout_credits bigint,
  payout_status text,
  transfer_id text,
  payout_key text,
  created boolean
)
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_key text;
  let_existing public.transactions;
  let_config private.owner_configs;
  let_credits bigint;
  let_fee bigint;
  let_transfer bigint;
  let_payout_id text;
begin
  if arg_period is null or arg_period <> date_trunc('month', arg_period)::date then
    raise exception 'payout_period_must_start_a_month' using errcode = '22023';
  end if;

  if arg_cutoff is null or arg_cutoff > now() then
    raise exception 'payout_cutoff_must_be_past' using errcode = '22023';
  end if;

  if arg_minimum_credits is null or arg_minimum_credits <= 0 then
    raise exception 'payout_minimum_must_be_positive' using errcode = '22023';
  end if;

  if arg_fee_flat_credits is null or arg_fee_flat_credits < 0 then
    raise exception 'payout_fee_flat_must_not_be_negative' using errcode = '22023';
  end if;

  if arg_fee_percent is null or arg_fee_percent not between 0 and 100 then
    raise exception 'payout_fee_percent_out_of_range' using errcode = '22023';
  end if;

  let_key := format('payout:%s:%s', arg_owner_id, to_char(arg_period, 'YYYY-MM'));

  -- Serialises with reversals of this owner's earnings and with a second run
  -- racing this one. The second waits here, then finds the first's row.
  perform 1 from public.owners as o where o.id = arg_owner_id for update;
  if not found then
    raise exception 'owner_not_found' using errcode = 'P0002';
  end if;

  select * into let_existing
  from public.transactions as t
  where t.idempotency_key = let_key;

  if let_existing.id is not null then
    return query select
      let_existing.id,
      (-let_existing.credits - coalesce(let_existing.fee_credits, 0))::bigint,
      let_existing.status,
      let_existing.external_reference,
      let_key,
      false;
    return;
  end if;

  select * into let_config
  from private.owner_configs as c
  where c.owner_id = arg_owner_id;

  if let_config.stripe_account_id is null or let_config.payouts_status <> 'verified' then
    raise exception 'payout_account_not_verified'
      using errcode = '23514',
            detail = format('Owner %s has payouts status %s.',
              arg_owner_id, coalesce(let_config.payouts_status, 'not_started'));
  end if;

  select tc.credits into let_credits
  from private.transferable_credits(arg_cutoff, arg_owner_id) as tc;

  let_credits := coalesce(let_credits, 0);

  if let_credits < arg_minimum_credits then
    return;
  end if;

  -- transactions.credits is an integer: $214,748.36 in one row.
  if let_credits > 2147483647 then
    raise exception 'payout_too_large_for_one_row'
      using errcode = '22003',
            detail = format('%s credits for owner %s.', let_credits, arg_owner_id);
  end if;

  -- Multiply before dividing: arg_fee_percent / 100 is 0 in integer
  -- arithmetic. The division rounds a fractional credit down.
  let_fee := arg_fee_flat_credits + let_credits * arg_fee_percent / 100;

  -- A fee that swallows the payout means the minimum and the fee disagree in
  -- payout-rules.ts. Nothing here can pay a provider less than nothing.
  if let_fee >= let_credits then
    raise exception 'payout_fee_exceeds_payout'
      using errcode = '23514',
            detail = format('A %s credit fee on %s credits for owner %s.',
              let_fee, let_credits, arg_owner_id);
  end if;

  -- Stripe moves whole cents. $25.01 is 250,100 credits and a 32,501 credit
  -- fee, which leaves 217,599: Stripe gets 217,500 and 99 stay in earnings.
  let_transfer := (let_credits - let_fee) / 100 * 100;

  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, held_at, payout_period, idempotency_key
  )
  values (
    arg_owner_id, 'payout', -(let_transfer + let_fee)::integer,
    (let_transfer + let_fee)::integer, let_fee::integer,
    'hold', now(), arg_period, let_key
  )
  returning id into let_payout_id;

  return query select
    let_payout_id, let_transfer, 'hold'::text, null::text, let_key, true;
end;
$$;

-- Settles a held payout with the Stripe transfer that paid it. Returns true
-- when this call settled it; the same transfer again returns false. A
-- different transfer, or a payout already failed, raises: either means two
-- outcomes for one payout.
create or replace function public.settle_payout (
  arg_payout_id text,
  arg_transfer_id text
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  let_payout public.transactions;
begin
  if arg_transfer_id is null or arg_transfer_id !~ '^tr_[0-9A-Za-z]+$' then
    raise exception 'invalid_transfer_id' using errcode = '22023';
  end if;

  select * into let_payout
  from public.transactions as t
  where t.id = arg_payout_id
    and t.transaction_type = 'payout'
  for update;

  if let_payout.id is null then
    raise exception 'payout_not_found' using errcode = 'P0002';
  end if;

  if let_payout.status = 'settled' then
    if let_payout.external_reference = arg_transfer_id then
      return false;
    end if;
    raise exception 'payout_transfer_conflict'
      using errcode = '23505',
            detail = format('%s already settled with %s.',
              arg_payout_id, let_payout.external_reference);
  end if;

  if let_payout.status = 'failed' then
    raise exception 'payout_already_failed'
      using errcode = '23514',
            detail = let_payout.failure_reason;
  end if;

  update public.transactions as t
  set status = 'settled',
      completed_at = now(),
      external_reference = arg_transfer_id
  where t.id = arg_payout_id;

  return true;
end;
$$;

-- Fails a held payout, so its earnings count as transferable again and its
-- fee is never earned: a failed row drops out of every balance and every fee
-- sum. Returns
-- true when this call failed it; a payout already failed returns false. A
-- settled payout raises: money moved, and undoing that is a reversal row.
create or replace function public.fail_payout (
  arg_payout_id text,
  arg_reason text
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  let_payout public.transactions;
begin
  if arg_reason is null or length(trim(arg_reason)) = 0 then
    raise exception 'payout_failure_reason_required' using errcode = '22023';
  end if;

  select * into let_payout
  from public.transactions as t
  where t.id = arg_payout_id
    and t.transaction_type = 'payout'
  for update;

  if let_payout.id is null then
    raise exception 'payout_not_found' using errcode = 'P0002';
  end if;

  if let_payout.status = 'failed' then
    return false;
  end if;

  if let_payout.status = 'settled' then
    raise exception 'payout_already_settled'
      using errcode = '23514',
            detail = format('%s settled with %s.',
              arg_payout_id, let_payout.external_reference);
  end if;

  update public.transactions as t
  set status = 'failed',
      completed_at = now(),
      failure_reason = arg_reason
  where t.id = arg_payout_id;

  return true;
end;
$$;

-- Records Stripe pulling a settled payout's transfer back, in full or in
-- part, as a reversal row against the payout. The money is back in the
-- platform's balance, so the reversed amount counts as transferable again:
-- the provider is still owed those earnings unless the invocations behind
-- them are reversed too, which is a separate decision.
--
-- arg_reversed_credits is the transfer's total reversed so far, from the
-- event, in credits. One reversal row per payout: a redelivered event
-- returns the existing row with created = false, and the caller compares
-- reversed_credits to spot a second, larger reversal it must record by hand.
-- A transfer that isn't a Varis payout returns no row.
--
-- A reversal of the whole transfer undoes the whole payout: the gross goes
-- back to earnings and the fee comes back with it. A partial one returns only
-- what was pulled back, and Varis keeps the fee. reversed_credits is always
-- in transfer terms, so it compares with what Stripe reports either way.
create or replace function public.reverse_payout (
  arg_transfer_id text,
  arg_reversed_credits integer,
  arg_reason text
)
returns table (reversal_id text, reversed_credits integer, created boolean)
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_payout public.transactions;
  let_existing public.transactions;
begin
  if arg_transfer_id is null or arg_transfer_id !~ '^tr_[0-9A-Za-z]+$' then
    raise exception 'invalid_transfer_id' using errcode = '22023';
  end if;

  if arg_reversed_credits is null or arg_reversed_credits <= 0 then
    raise exception 'reversed_credits_must_be_positive' using errcode = '22023';
  end if;

  select * into let_payout
  from public.transactions as t
  where t.external_reference = arg_transfer_id
    and t.transaction_type = 'payout';

  if let_payout.id is null then
    return;
  end if;

  perform 1 from public.owners as o where o.id = let_payout.owner_id for update;

  select * into let_existing
  from public.transactions as t
  where t.parent_transaction_id = let_payout.id
    and t.transaction_type = 'reversal';

  if let_existing.id is not null then
    return query select
      let_existing.id,
      let_existing.credits + coalesce(let_existing.fee_credits, 0),
      false;
    return;
  end if;

  if let_payout.fee_credits is not null
    and arg_reversed_credits = -let_payout.credits - let_payout.fee_credits then
    return query select
      private.insert_reversal(let_payout.id, arg_reason, 'stripe'),
      arg_reversed_credits,
      true;
    return;
  end if;

  return query select
    private.insert_reversal(let_payout.id, arg_reason, 'stripe', arg_reversed_credits),
    arg_reversed_credits,
    true;
end;
$$;

revoke all on function public.transferable_earnings (timestamptz) from public, anon, authenticated;
revoke all on function public.held_payouts () from public, anon, authenticated;
revoke all on function public.record_payout (text, date, timestamptz, bigint, bigint, integer) from public, anon, authenticated;
revoke all on function public.settle_payout (text, text) from public, anon, authenticated;
revoke all on function public.fail_payout (text, text) from public, anon, authenticated;
revoke all on function public.reverse_payout (text, integer, text) from public, anon, authenticated;

grant execute on function public.transferable_earnings (timestamptz) to service_role;
grant execute on function public.held_payouts () to service_role;
grant execute on function public.record_payout (text, date, timestamptz, bigint, bigint, integer) to service_role;
grant execute on function public.settle_payout (text, text) to service_role;
grant execute on function public.fail_payout (text, text) to service_role;
grant execute on function public.reverse_payout (text, integer, text) to service_role;
