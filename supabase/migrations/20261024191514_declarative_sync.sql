SET local check_function_bodies = off;

DROP FUNCTION "public"."record_payout"(text, date, timestamp WITH time zone, bigint, bigint, integer);

CREATE OR REPLACE FUNCTION public.record_payout (
  arg_owner_id         text,
  arg_period           date,
  arg_cutoff           timestamp with time zone,
  arg_minimum_credits  bigint,
  arg_fee_flat_credits bigint,
  arg_fee_percent      integer
)
  RETURNS TABLE (
    payout_id      text,
    payout_credits bigint,
    payout_status  text,
    transfer_id    text,
    payout_key     text,
    created        boolean
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_key text;
  let_existing public.transactions;
  let_config private.owner_configs;
  let_credits bigint;
  let_fee_cents bigint;
  let_fee bigint;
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

  if arg_fee_flat_credits is null or arg_fee_flat_credits < 0
    or arg_fee_flat_credits % 100 <> 0 then
    raise exception 'payout_fee_flat_must_be_whole_cents' using errcode = '22023';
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

  -- The percentage in cents. let_credits is already whole cents, rounded down
  -- by transferable_credits, so / 100 is exact; integer division then drops
  -- any fraction of a cent from the percentage. $25.01 is 2,501 cents, and
  -- 1% of it is 25 cents, not 25.01.
  let_fee_cents := (let_credits / 100) * arg_fee_percent / 100;
  let_fee := arg_fee_flat_credits + let_fee_cents * 100;

  -- A fee that swallows the payout means the minimum and the fee disagree in
  -- payout-rules.ts. Nothing here can pay a provider less than nothing.
  if let_fee >= let_credits then
    raise exception 'payout_fee_exceeds_payout'
      using errcode = '23514',
            detail = format('A %s credit fee on %s credits for owner %s.',
              let_fee, let_credits, arg_owner_id);
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, held_at, payout_period, idempotency_key
  )
  values (
    arg_owner_id, 'payout', -let_credits::integer, let_credits::integer, let_fee::integer,
    'hold', now(), arg_period, let_key
  )
  returning id into let_payout_id;

  return query select
    let_payout_id, let_credits - let_fee, 'hold'::text, null::text, let_key, true;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."record_payout"(text, date, timestamp WITH time zone, bigint, bigint, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."record_payout"(text, date, timestamp WITH time zone, bigint, bigint, integer) TO "postgres", "service_role";
