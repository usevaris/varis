SET local check_function_bodies = off;

CREATE TABLE "private"."platform_withdrawals" (
  "id"               bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "stripe_payout_id" text                     NOT NULL,
  "kind"             text                     NOT NULL,
  "amount_cents"     bigint                   NOT NULL,
  "occurred_at"      timestamp with time zone NOT NULL,
  "recorded_at"      timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "platform_withdrawals_amount_positive" CHECK ((amount_cents > 0)),
  CONSTRAINT "platform_withdrawals_kind_valid" CHECK ((kind = ANY (ARRAY['paid'::text, 'failed'::text]))),
  CONSTRAINT "platform_withdrawals_one_per_kind" UNIQUE (stripe_payout_id, kind),
  CONSTRAINT "platform_withdrawals_payout_id_format" CHECK ((stripe_payout_id ~ '^po_[0-9A-Za-z]+$'::text)),
  CONSTRAINT "platform_withdrawals_pkey" PRIMARY KEY (id)
);

ALTER TABLE "private"."platform_withdrawals"
  ENABLE ROW LEVEL SECURITY;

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

  -- An earning that was reversed returned its fee along with it.
  select coalesce(sum(e.fee_credits), 0)
  into let_fee_credits
  from public.transactions as e
  where e.transaction_type = 'earning'
    and e.status = 'settled'
    and not exists (
      select 1
      from public.transactions as r
      where r.transaction_type = 'reversal'
        and r.parent_transaction_id = e.id
    );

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

CREATE OR REPLACE FUNCTION public.record_platform_payout (
  arg_stripe_payout_id text,
  arg_kind             text,
  arg_amount_cents     bigint,
  arg_occurred_at      timestamp with time zone
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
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
$function$;

REVOKE ALL ON FUNCTION "public"."platform_position"(bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."platform_position"(bigint) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."record_platform_payout"(text, text, bigint, timestamp WITH time zone) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."record_platform_payout"(text, text, bigint, timestamp WITH time zone) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "private"."platform_withdrawals" TO "postgres";
