SET local check_function_bodies = off;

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
    -t.credits::bigint,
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

REVOKE ALL ON FUNCTION "public"."held_payouts"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."held_payouts"() TO "postgres", "service_role";
