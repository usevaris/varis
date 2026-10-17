SET local check_function_bodies = off;

DROP VIEW "public"."balances";

ALTER TABLE "public"."transactions"
  DROP CONSTRAINT "transactions_references_shape";

ALTER TABLE "private"."owner_configs"
  ADD COLUMN "payout_country" text;

ALTER TABLE "public"."transactions"
  ADD COLUMN "payout_period" date;

ALTER TABLE "public"."transactions"
  ADD COLUMN "idempotency_key" text;

ALTER TABLE "public"."transactions"
  ADD COLUMN "failure_reason" text;

CREATE OR REPLACE FUNCTION private.transactions_guard_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
begin
  if new.id is distinct from old.id
    or new.owner_id is distinct from old.owner_id
    or new.transaction_type is distinct from old.transaction_type
    or new.credits is distinct from old.credits
    or new.gross_credits is distinct from old.gross_credits
    or new.fee_credits is distinct from old.fee_credits
    or new.invocation_id is distinct from old.invocation_id
    or new.parent_transaction_id is distinct from old.parent_transaction_id
    or new.payout_period is distinct from old.payout_period
    or new.idempotency_key is distinct from old.idempotency_key
    or new.created_at is distinct from old.created_at
  then
    raise exception 'transaction_amounts_are_immutable'
      using errcode = '23514',
            detail = 'Only status and its timestamps may change. Correct a transaction with a reversal row.';
  end if;

  -- Forward only. hold -> settled, hold -> failed. Nothing else, ever.
  -- A settled row does not become failed, and neither terminal state moves
  -- again: undoing a settlement is a reversal row, not an edit.
  if old.status <> new.status then
    if not (old.status = 'hold' and new.status in ('settled', 'failed')) then
      raise exception 'invalid_status_transition'
        using errcode = '23514',
              detail = format('%s -> %s is not allowed', old.status, new.status);
    end if;
  end if;

  -- The two outcome fields of a payout, written once as it leaves hold: the
  -- transfer as it settles, the reason as it fails. A payout is held before
  -- Stripe is called, so neither can exist on insert. Every other row, and
  -- every other moment, keeps both exactly as they were.
  if new.external_reference is distinct from old.external_reference
    and not (
      old.transaction_type = 'payout'
      and old.status = 'hold' and new.status = 'settled'
      and old.external_reference is null
    )
  then
    raise exception 'transaction_amounts_are_immutable'
      using errcode = '23514',
            detail = 'external_reference is set once, when a payout settles.';
  end if;

  if new.failure_reason is distinct from old.failure_reason
    and not (
      old.transaction_type = 'payout'
      and old.status = 'hold' and new.status = 'failed'
      and old.failure_reason is null
    )
  then
    raise exception 'transaction_amounts_are_immutable'
      using errcode = '23514',
            detail = 'failure_reason is set once, when a payout fails.';
  end if;

  -- Write-once timestamps. A second settle would otherwise silently move the
  -- clock and break any reconstruction of a past balance.
  if old.held_at is not null and new.held_at is distinct from old.held_at then
    raise exception 'held_at_is_write_once' using errcode = '23514';
  end if;

  if old.completed_at is not null and new.completed_at is distinct from old.completed_at then
    raise exception 'completed_at_is_write_once' using errcode = '23514';
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.transferable_credits (
  arg_cutoff   timestamp with time zone,
  arg_owner_id text                     DEFAULT NULL::text
)
  RETURNS TABLE (
    owner_id text,
    credits  bigint
  )
  LANGUAGE sql
  STABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select
    t.owner_id,
    (greatest(0, sum(t.credits)) / 100 * 100)::bigint
  from public.transactions as t
  left join public.transactions as p
    on p.id = t.parent_transaction_id
  where (arg_owner_id is null or t.owner_id = arg_owner_id)
    and (
      (t.transaction_type = 'earning'
        and t.status = 'settled'
        and t.completed_at <= arg_cutoff)
      or (t.transaction_type = 'payout'
        and t.status in ('hold', 'settled'))
      or (t.transaction_type = 'transfer_out'
        and t.status = 'settled')
      or (t.transaction_type = 'reversal'
        and (
          (p.transaction_type = 'earning' and p.completed_at <= arg_cutoff)
          or p.transaction_type in ('payout', 'transfer_out')
        ))
    )
  group by t.owner_id;
$function$;

CREATE OR REPLACE FUNCTION public.fail_payout (
  arg_payout_id text,
  arg_reason    text
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.record_payout (
  arg_owner_id        text,
  arg_period          date,
  arg_cutoff          timestamp with time zone,
  arg_minimum_credits bigint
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
      -let_existing.credits::bigint,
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

  insert into public.transactions (
    owner_id, transaction_type, credits, status, held_at,
    payout_period, idempotency_key
  )
  values (
    arg_owner_id, 'payout', -let_credits::integer, 'hold', now(),
    arg_period, let_key
  )
  returning id into let_payout_id;

  return query select let_payout_id, let_credits, 'hold'::text, null::text, let_key, true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_payout_account_country (
  arg_stripe_account_id text,
  arg_country           text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_owner_id text;
  let_country text;
begin
  if arg_country is null or arg_country !~ '^[A-Z]{2}$' then
    raise exception 'invalid_payout_country' using errcode = '22023';
  end if;

  update private.owner_configs as c
  set payout_country = coalesce(c.payout_country, arg_country)
  where c.stripe_account_id = arg_stripe_account_id
  returning c.owner_id, c.payout_country into let_owner_id, let_country;

  if let_owner_id is not null and let_country <> arg_country then
    raise exception 'payout_country_conflict'
      using errcode = '23505',
            detail = format('%s is recorded in %s, not %s.',
              arg_stripe_account_id, let_country, arg_country);
  end if;

  return let_owner_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.settle_payout (
  arg_payout_id   text,
  arg_transfer_id text
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.transferable_earnings (
  arg_cutoff timestamp with time zone
)
  RETURNS TABLE (
    owner_id             text,
    transferable_credits bigint,
    stripe_account_id    text,
    payouts_status       text,
    payout_country       text
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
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
$function$;

ALTER TABLE "private"."owner_configs"
  ADD CONSTRAINT "owner_configs_payout_country_format" CHECK ((payout_country ~ '^[A-Z]{2}$'::text));

ALTER TABLE "private"."owner_configs"
  ADD CONSTRAINT "owner_configs_payout_country_needs_account" CHECK (((payout_country IS NULL) OR (stripe_account_id IS NOT NULL)));

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_failure_reason_shape" CHECK (
CASE
    WHEN ((transaction_type = 'payout'::text) AND (status = 'failed'::text)) THEN ((failure_reason IS NOT NULL) AND (length(TRIM(BOTH FROM failure_reason)) > 0))
    ELSE (failure_reason IS NULL)
END);

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_payout_shape" CHECK (
CASE
    WHEN (transaction_type = 'payout'::text) THEN ((payout_period IS NOT NULL) AND (idempotency_key IS
      NOT NULL) AND (payout_period = (date_trunc('month'::text, (payout_period)::timestamp with time zone))::date))
    ELSE ((payout_period IS NULL) AND (idempotency_key IS NULL))
END);

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_references_shape" CHECK (
CASE transaction_type
    WHEN 'invocation'::text THEN ((invocation_id IS NOT NULL) AND (parent_transaction_id IS NULL) AND (external_reference IS NULL))
    WHEN 'earning'::text THEN ((invocation_id IS NOT NULL) AND (parent_transaction_id IS NULL) AND (external_reference IS NULL))
    WHEN 'reversal'::text THEN ((parent_transaction_id IS NOT NULL) AND (external_reference IS NULL))
    WHEN 'transfer_in'::text THEN ((parent_transaction_id IS NOT NULL) AND (invocation_id IS NULL) AND (external_reference IS NULL))
    WHEN 'transfer_out'::text THEN ((parent_transaction_id IS NULL) AND (invocation_id IS NULL) AND (external_reference IS NULL))
    WHEN 'topup'::text THEN ((invocation_id IS NULL) AND (parent_transaction_id IS NULL) AND (external_reference IS NOT NULL))
    WHEN 'payout'::text THEN ((invocation_id IS NULL) AND (parent_transaction_id IS NULL) AND ((external_reference IS NOT NULL) = (status = 'settled'::text)))
    ELSE ((invocation_id IS NULL) AND (parent_transaction_id IS NULL) AND (external_reference IS NULL))
END);

CREATE VIEW "public"."balances" WITH (security_invoker=true) AS  SELECT o.id AS owner_id,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = ANY (ARRAY['hold'::text, 'settled'::text])) AND (t.pool = 'credits'::text))), (0)::bigint) AS available_credits,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = 'settled'::text) AND (t.pool = 'credits'::text))), (0)::bigint) AS settled_credits,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = ANY (ARRAY['hold'::text, 'settled'::text])) AND (t.pool = 'earnings'::text))), (0)::bigint) AS available_earnings,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = 'settled'::text) AND (t.pool = 'earnings'::text))), (0)::bigint) AS settled_earnings,
    COALESCE(sum(t.fee_credits) FILTER (WHERE ((t.status = 'settled'::text) AND (t.transaction_type = 'earning'::text))), (0)::bigint) AS lifetime_fee_credits
   FROM (public.owners o
     LEFT JOIN ( SELECT tx.id,
            tx.owner_id,
            tx.transaction_type,
            tx.credits,
            tx.gross_credits,
            tx.fee_credits,
            tx.status,
            tx.invocation_id,
            tx.parent_transaction_id,
            tx.reversal_reason,
            tx.reversed_by,
            tx.external_reference,
            tx.payout_period,
            tx.idempotency_key,
            tx.failure_reason,
            tx.created_at,
            tx.held_at,
            tx.completed_at,
                CASE
                    WHEN (tx.transaction_type = ANY (ARRAY['topup'::text, 'grant'::text, 'invocation'::text, 'transfer_in'::text])) THEN 'credits'::text
                    WHEN (tx.transaction_type = ANY (ARRAY['earning'::text, 'payout'::text, 'transfer_out'::text])) THEN 'earnings'::text
                    WHEN (tx.transaction_type = 'reversal'::text) THEN
                    CASE
                        WHEN (parent.transaction_type = ANY (ARRAY['topup'::text, 'grant'::text, 'invocation'::text, 'transfer_in'::text])) THEN 'credits'::text
                        ELSE 'earnings'::text
                    END
                    ELSE NULL::text
                END AS pool
           FROM (public.transactions tx
             LEFT JOIN public.transactions parent ON ((parent.id = tx.parent_transaction_id)))) t ON ((t.owner_id = o.id)))
  GROUP BY o.id;

CREATE UNIQUE INDEX transactions_idempotency_key_idx ON public.transactions USING btree (idempotency_key)
  WHERE (idempotency_key IS NOT NULL);

COMMENT ON VIEW "public"."balances" IS 'Derived balances per owner. Available counts open holds; settled does not. Never cached, never stored.';

GRANT EXECUTE ON FUNCTION "private"."transferable_credits"(timestamp WITH time zone, text) TO "postgres";

REVOKE ALL ON FUNCTION "public"."fail_payout"(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."fail_payout"(text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."record_payout"(text, date, timestamp WITH time zone, bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."record_payout"(text, date, timestamp WITH time zone, bigint) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."set_payout_account_country"(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."set_payout_account_country"(text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."settle_payout"(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."settle_payout"(text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."transferable_earnings"(timestamp WITH time zone) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."transferable_earnings"(timestamp WITH time zone) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."balances" TO "anon", "authenticated", "postgres", "service_role";
