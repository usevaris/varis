SET local check_function_bodies = off;

ALTER TABLE "public"."transactions"
  DROP CONSTRAINT "transactions_fees_shape";

DROP FUNCTION "private"."fee_credits"(integer);

DROP FUNCTION "public"."record_payout"(text, date, timestamp WITH time zone, bigint);

DROP FUNCTION "public"."search_services"(text, text[], integer, integer, real, text);

CREATE OR REPLACE FUNCTION private.fee_credits (
  arg_price_credits integer
)
  RETURNS integer
  LANGUAGE plpgsql
  IMMUTABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
begin
  if arg_price_credits % 100 <> 0 then
    raise exception 'price_not_whole_cents'
      using errcode = '22023',
            detail = format('%s credits.', arg_price_credits);
  end if;

  return (arg_price_credits::bigint * 5 / 100)::integer;
end;
$function$;

CREATE OR REPLACE FUNCTION private.insert_reversal (
  arg_transaction_id text,
  arg_reason         text,
  arg_reversed_by    text,
  arg_credits        integer DEFAULT NULL::integer
)
  RETURNS text
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_parent public.transactions;
  let_reversal_id text;
begin
  select * into let_parent
  from public.transactions
  where id = arg_transaction_id;

  if let_parent.id is null then
    raise exception 'transaction_not_found' using errcode = 'P0002';
  end if;

  if let_parent.status <> 'settled' then
    raise exception 'only_settled_transactions_reverse'
      using errcode = '23514',
            detail = format('This transaction is %s.', let_parent.status);
  end if;

  if let_parent.transaction_type = 'reversal' then
    raise exception 'cannot_reverse_a_reversal' using errcode = '23514';
  end if;

  -- A partial amount is signed like the reversal it makes, and no larger
  -- than the row it reverses.
  if arg_credits is not null and (
    (let_parent.gross_credits is not null and let_parent.transaction_type <> 'payout')
    or sign(arg_credits) <> -sign(let_parent.credits)
    or abs(arg_credits) > abs(let_parent.credits)
  ) then
    raise exception 'invalid_partial_reversal'
      using errcode = '22023',
            detail = format('%s credits against %s on %s.',
              arg_credits, let_parent.credits, let_parent.id);
  end if;

  -- Opposite sign, same magnitude, same owner, same pool. The pair nets to
  -- zero by plain addition, which is why public.balances needs no reversal
  -- logic of its own.
  --
  -- Fees mirror too, so a reversed call returns the buyer's fee with the
  -- charge, and a reversed payout returns its fee with the earnings. Keeping
  -- the fee on a refund would charge someone for revenue Varis did not earn.
  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, invocation_id, parent_transaction_id,
    reversal_reason, reversed_by, completed_at
  )
  values (
    let_parent.owner_id, 'reversal', coalesce(arg_credits, -let_parent.credits),
    case when arg_credits is null then -let_parent.gross_credits end,
    case when arg_credits is null then -let_parent.fee_credits end,
    'settled', let_parent.invocation_id, let_parent.id,
    arg_reason, arg_reversed_by, now()
  )
  returning id into let_reversal_id;

  return let_reversal_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.check_invocation_allowed (
  arg_agent_id   text,
  arg_service_id text
)
  RETURNS TABLE (
    allowed           boolean,
    reason            text,
    price_credits     integer,
    shortfall_credits integer
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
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
  let_price := let_price + private.fee_credits(let_price);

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
$function$;

CREATE OR REPLACE FUNCTION public.held_payouts()
  RETURNS TABLE (
    payout_id         text,
    owner_id          text,
    payout_credits    bigint,
    payout_key        text,
    payout_period     date,
    stripe_account_id text
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.hold_invocation_credits (
  arg_invocation_id text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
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
  let_fee := private.fee_credits(let_invocation.price_credits);
  let_credits := let_invocation.price_credits + let_fee;

  -- THE LOCK. Serializes every credit-spending call for this owner.
  --
  -- Without it two concurrent invocations each read a balance that covers
  -- them, neither sees the other's hold, both pass, and the owner goes
  -- negative. Held until the surrounding transaction commits.
  perform 1 from public.owners where id = let_invocation.agent_owner_id for update;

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
    status, invocation_id, held_at
  )
  values (
    let_invocation.agent_owner_id, 'invocation', -let_credits, let_credits, let_fee,
    'hold', arg_invocation_id, now()
  )
  returning id into let_transaction_id;

  return let_transaction_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.owner_payout_account (
  arg_owner_id text,
  arg_user_id  uuid,
  arg_cutoff   timestamp with time zone
)
  RETURNS TABLE (
    stripe_account_id    text,
    payouts_status       text,
    transferable_credits bigint,
    last_payout_credits  bigint,
    last_payout_status   text,
    last_payout_at       timestamp with time zone
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'user % is not a member of owner %', arg_user_id, arg_owner_id
      using errcode = '42501';
  end if;

  if arg_cutoff is null then
    raise exception 'payout_cutoff_required' using errcode = '22023';
  end if;

  return query
    select
      c.stripe_account_id,
      coalesce(c.payouts_status, 'not_started'),
      coalesce(
        (select tc.credits
          from private.transferable_credits(arg_cutoff, arg_owner_id) as tc),
        0
      )::bigint,
      (-p.credits - coalesce(p.fee_credits, 0))::bigint,
      p.status,
      coalesce(p.completed_at, p.created_at)
    from public.owners as o
    left join private.owner_configs as c on c.owner_id = o.id
    left join lateral (
      select t.credits, t.fee_credits, t.status, t.completed_at, t.created_at
      from public.transactions as t
      where t.owner_id = o.id
        and t.transaction_type = 'payout'
      order by t.payout_period desc, t.created_at desc
      limit 1
    ) as p on true
    where o.id = arg_owner_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_position (
  arg_stripe_balance_cents bigint
)
  RETURNS TABLE (
    customer_credits_cents  bigint,
    provider_earnings_cents bigint,
    liabilities_cents       bigint,
    equity_cents            bigint,
    fees_earned_cents       bigint,
    withdrawn_cents         bigint,
    withdrawable_cents      bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.record_payout (
  arg_owner_id         text,
  arg_period           date,
  arg_cutoff           timestamp with time zone,
  arg_minimum_credits  bigint,
  arg_fee_flat_credits bigint,
  arg_fee_basis_points integer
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

  if arg_fee_basis_points is null or arg_fee_basis_points not between 0 and 10000 then
    raise exception 'payout_fee_basis_points_out_of_range' using errcode = '22023';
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

  -- Whole cents in, whole cents out: let_credits is rounded down to cents by
  -- transferable_credits, and the percentage is rounded down to cents here.
  let_fee := arg_fee_flat_credits
    + (let_credits * arg_fee_basis_points / 10000) / 100 * 100;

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

CREATE OR REPLACE FUNCTION public.reverse_payout (
  arg_transfer_id      text,
  arg_reversed_credits integer,
  arg_reason           text
)
  RETURNS TABLE (
    reversal_id      text,
    reversed_credits integer,
    created          boolean
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.search_services (
  arg_query             text    DEFAULT NULL::text,
  arg_category_slugs    text[]  DEFAULT NULL::text[],
  arg_max_price_credits integer DEFAULT NULL::integer,
  arg_limit             integer DEFAULT 20,
  arg_cursor_rank       real    DEFAULT NULL::real,
  arg_cursor_id         text    DEFAULT NULL::text,
  arg_service_id        text    DEFAULT NULL::text
)
  RETURNS TABLE (
    id            text,
    slug          text,
    name          text,
    description   text,
    instructions  text,
    service_type  text,
    price_credits integer,
    version       text,
    status        text,
    provider_name text,
    categories    text[],
    input_schema  jsonb,
    output_schema jsonb,
    created_at    timestamp with time zone,
    updated_at    timestamp with time zone,
    rank          real
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_query tsquery;
  let_limit integer;
begin
  -- Cap the page size here as well as in the route. The route is one caller;
  -- the function is the boundary.
  let_limit := least(greatest(coalesce(arg_limit, 20), 1), 100);

  -- websearch_to_tsquery parses what people actually type: bare words, "quoted
  -- phrases", OR, and -excluded. Unlike to_tsquery it never raises on
  -- malformed input, so a caller cannot 500 the endpoint with a stray
  -- parenthesis.
  --
  -- The tradeoff: no prefix matching. websearch_to_tsquery has no syntax for
  -- 'weath:*', so a truncated term matches nothing. If agents send partial
  -- words often enough to matter, this is where you would switch to
  -- to_tsquery with the input sanitised and ':*' appended.
  if arg_query is not null and length(trim(arg_query)) > 0 then
    let_query := websearch_to_tsquery('english', arg_query);
  end if;

  return query
  select
    s.id,
    s.slug,
    s.name,
    s.description,
    s.instructions,
    s.service_type,
    s.price_credits + private.fee_credits(s.price_credits),
    s.version,
    s.status,
    o.name as provider_name,
    coalesce(
      array(
        select a.category_slug
        from public.service_category_assignments as a
        where a.service_id = s.id
        order by a.category_slug
      ),
      array[]::text[]
    ) as categories,
    s.input_schema,
    s.output_schema,
    s.created_at,
    s.updated_at,
    -- A constant rank when nobody searched, so the ordering below stays
    -- well-defined and the cursor keeps working on an unfiltered browse.
    case
      when let_query is null then 0::real
      else ts_rank(s.search_vector, let_query)
    end as rank
  from public.services as s
  join public.owners as o on o.id = s.owner_id
  where s.status = 'published'
    and (arg_service_id is null or s.id = arg_service_id)
    and (let_query is null or s.search_vector @@ let_query)
    and (
      arg_max_price_credits is null
      or s.price_credits + private.fee_credits(s.price_credits) <= arg_max_price_credits
    )
    -- Matches a service carrying ANY of the requested categories. && is array
    -- overlap. Requiring all of them would be @>, and would return almost
    -- nothing in practice.
    and (
      arg_category_slugs is null
      or cardinality(arg_category_slugs) = 0
      or exists (
        select 1
        from public.service_category_assignments as a
        where a.service_id = s.id
          and a.category_slug = any (arg_category_slugs)
      )
    )
    -- The keyset comparison. Read it as: strictly worse rank, or the same rank
    -- and a later id. id breaks ties so the ordering is total, which is what
    -- makes paging stable.
    and (
      arg_cursor_rank is null
      or arg_cursor_id is null
      or (
        case
          when let_query is null then 0::real
          else ts_rank(s.search_vector, let_query)
        end,
        s.id
      ) < (arg_cursor_rank, arg_cursor_id)
    )
  -- Must mirror the comparison above exactly, including direction, or paging
  -- silently skips rows.
  order by rank desc, s.id desc
  limit let_limit;
end;
$function$;

CREATE OR REPLACE FUNCTION public.settle_invocation (
  arg_invocation_id text
)
  RETURNS TABLE (
    invocation_transaction_id text,
    earning_transaction_id    text
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_hold public.transactions;
  let_provider_owner_id text;
  let_price integer;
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

  -- The earning comes off the HOLD, not from services.price_credits or the
  -- current fee rate. Re-reading either would let a change mid-flight make the
  -- consumer's charge and the provider's earning disagree.
  --
  -- The buyer paid price + fee; the provider earns the whole price and pays
  -- no fee. The fee stays on the invocation row, where the buyer paid it.
  let_price := let_hold.gross_credits - let_hold.fee_credits;

  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, invocation_id, completed_at
  )
  values (
    let_provider_owner_id, 'earning', let_price, let_price, 0,
    'settled', arg_invocation_id, now()
  )
  returning id into let_earning_id;

  return query select let_hold.id, let_earning_id;
end;
$function$;

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_fees_shape" CHECK (
CASE
    WHEN (transaction_type = 'earning'::text) THEN ((gross_credits IS NOT NULL) AND (fee_credits IS
      NOT NULL) AND (gross_credits > 0) AND (fee_credits >= 0) AND (credits = (gross_credits - fee_credits)))
    WHEN (transaction_type = ANY (ARRAY['invocation'::text, 'payout'::text])) THEN
      (((gross_credits IS NULL) AND (fee_credits IS NULL)) OR ((gross_credits > 0) AND (fee_credits >= 0) AND (fee_credits < gross_credits) AND (credits = (- gross_credits))))
    WHEN (transaction_type = 'reversal'::text) THEN
      (((gross_credits IS NULL) AND (fee_credits IS NULL)) OR ((gross_credits < 0) AND (fee_credits <= 0) AND ((credits = (gross_credits - fee_credits)) OR (credits = (-
      gross_credits)))))
    ELSE ((gross_credits IS NULL) AND (fee_credits IS NULL))
END);

COMMENT ON COLUMN "public"."transactions"."credits" IS 'Signed amount that moves the balance. GROSS on an invocation or payout, NET on an earning. Sum this and nothing else.';

COMMENT ON FUNCTION "private"."fee_credits"(integer) IS 'The buyer fee on a price: 5%, exact, because prices are whole cents.';

COMMENT ON FUNCTION "public"."hold_invocation_credits"(text) IS 'Reserves price plus buyer fee under lock. Null for a free service. Raises insufficient_funds with the shortfall in DETAIL.';

COMMENT ON FUNCTION "public"."search_services"(text, text[], integer, integer, real, text, text) IS 'Ranked, keyset-paginated discovery over published services. Never returns endpoint_url.';

COMMENT ON FUNCTION "public"."settle_invocation"(text) IS 'Settles the hold and writes the provider earning, the full price, in one statement.';

GRANT EXECUTE ON FUNCTION "private"."fee_credits"(integer) TO "postgres";

REVOKE ALL ON FUNCTION "public"."record_payout"(text, date, timestamp WITH time zone, bigint, bigint, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."record_payout"(text, date, timestamp WITH time zone, bigint, bigint, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."search_services"(text, text[], integer, integer, real, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."search_services"(text, text[], integer, integer, real, text, text) TO "postgres", "service_role";
