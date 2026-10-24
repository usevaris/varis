SET local check_function_bodies = off;

ALTER TABLE "private"."platform_withdrawals"
  DROP CONSTRAINT "platform_withdrawals_amount_positive";

DROP FUNCTION "public"."admin_platform_position"(uuid, bigint);

DROP FUNCTION "public"."platform_position"(bigint);

DROP FUNCTION "public"."record_platform_payout"(text, text, bigint, timestamp WITH time zone);

ALTER TABLE "private"."platform_withdrawals"
  RENAME COLUMN "amount_cents" TO "amount_credits";
UPDATE "private"."platform_withdrawals" SET "amount_credits" = "amount_credits" * 100;

CREATE OR REPLACE FUNCTION public.admin_platform_position (
  arg_user_id                uuid,
  arg_stripe_balance_credits bigint
)
  RETURNS TABLE (
    customer_credits          bigint,
    provider_earnings_credits bigint,
    liabilities_credits       bigint,
    equity_credits            bigint,
    fees_earned_credits       bigint,
    withdrawn_credits         bigint,
    withdrawable_credits      bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
begin
  perform private.require_platform_admin(arg_user_id);

  return query
  select * from public.platform_position(arg_stripe_balance_credits);
end;
$function$;

CREATE OR REPLACE FUNCTION public.platform_position (
  arg_stripe_balance_credits bigint
)
  RETURNS TABLE (
    customer_credits          bigint,
    provider_earnings_credits bigint,
    liabilities_credits       bigint,
    equity_credits            bigint,
    fees_earned_credits       bigint,
    withdrawn_credits         bigint,
    withdrawable_credits      bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_customer_credits bigint;
  let_provider_credits bigint;
  let_fee_credits bigint;
  let_withdrawn_credits bigint;
  let_equity_credits bigint;
begin
  select
    coalesce(sum(greatest(b.settled_credits, 0)), 0),
    coalesce(sum(greatest(b.settled_earnings, 0)), 0)
  into let_customer_credits, let_provider_credits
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
  select coalesce(sum(w.amount_credits), 0)
  into let_withdrawn_credits
  from private.platform_withdrawals as w
  where w.kind = 'paid'
    and not exists (
      select 1
      from private.platform_withdrawals as f
      where f.kind = 'failed'
        and f.stripe_payout_id = w.stripe_payout_id
    );

  let_equity_credits := arg_stripe_balance_credits
    - let_customer_credits - let_provider_credits;

  return query select
    let_customer_credits,
    let_provider_credits,
    let_customer_credits + let_provider_credits,
    let_equity_credits,
    let_fee_credits,
    let_withdrawn_credits,
    greatest(0, least(let_fee_credits - let_withdrawn_credits, let_equity_credits));
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_platform_payout (
  arg_stripe_payout_id text,
  arg_kind             text,
  arg_amount_credits   bigint,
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
    stripe_payout_id, kind, amount_credits, occurred_at
  )
  values (arg_stripe_payout_id, arg_kind, arg_amount_credits, arg_occurred_at)
  on conflict (stripe_payout_id, kind) do nothing;

  get diagnostics let_inserted = row_count;
  return let_inserted > 0;
end;
$function$;

ALTER TABLE "private"."platform_withdrawals"
  ADD CONSTRAINT "platform_withdrawals_amount_positive" CHECK ((amount_credits > 0));

REVOKE ALL ON FUNCTION "public"."admin_platform_position"(uuid, bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_platform_position"(uuid, bigint) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."platform_position"(bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."platform_position"(bigint) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."record_platform_payout"(text, text, bigint, timestamp WITH time zone) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."record_platform_payout"(text, text, bigint, timestamp WITH time zone) TO "postgres", "service_role";
