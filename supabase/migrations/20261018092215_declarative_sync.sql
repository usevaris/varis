SET local check_function_bodies = off;

DROP FUNCTION "public"."set_payout_account_country"(text, text);

DROP FUNCTION "public"."set_payouts_status"(text, text);

CREATE OR REPLACE FUNCTION public.set_payouts_status (
  arg_stripe_account_id text,
  arg_payouts_status    text,
  arg_payout_country    text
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
  if arg_payouts_status not in ('pending', 'verified', 'restricted') then
    raise exception 'invalid payouts status %', arg_payouts_status
      using errcode = '22023';
  end if;

  if arg_payout_country is not null and arg_payout_country !~ '^[A-Z]{2}$' then
    raise exception 'invalid payout country %', arg_payout_country
      using errcode = '22023';
  end if;

  select c.owner_id, c.payout_country into let_owner_id, let_country
  from private.owner_configs as c
  where c.stripe_account_id = arg_stripe_account_id
  for update;

  if let_owner_id is null then
    return null;
  end if;

  if let_country is not null and arg_payout_country is not null
    and let_country <> arg_payout_country then
    raise exception 'payout_country_conflict'
      using errcode = '23505',
            detail = format('%s is recorded in %s, not %s.',
              arg_stripe_account_id, let_country, arg_payout_country);
  end if;

  update private.owner_configs as c
  set payouts_status = arg_payouts_status,
      payout_country = coalesce(c.payout_country, arg_payout_country)
  where c.owner_id = let_owner_id;

  return let_owner_id;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."set_payouts_status"(text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."set_payouts_status"(text, text, text) TO "postgres", "service_role";
