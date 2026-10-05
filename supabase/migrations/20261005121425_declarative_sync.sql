SET local check_function_bodies = off;

ALTER TABLE "private"."owner_configs"
  ADD COLUMN "stripe_account_id" text;

ALTER TABLE "private"."owner_configs"
  ADD COLUMN "payouts_status" text NOT NULL DEFAULT 'not_started'::text;

CREATE OR REPLACE FUNCTION public.owner_payout_account (
  arg_owner_id text,
  arg_user_id  uuid
)
  RETURNS TABLE (
    stripe_account_id text,
    payouts_status    text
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

  return query
    select
      c.stripe_account_id,
      coalesce(c.payouts_status, 'not_started')
    from public.owners as o
    left join private.owner_configs as c on c.owner_id = o.id
    where o.id = arg_owner_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_owner_stripe_account_id (
  arg_owner_id          text,
  arg_user_id           uuid,
  arg_stripe_account_id text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_stripe_account_id text;
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'user % is not a member of owner %', arg_user_id, arg_owner_id
      using errcode = '42501';
  end if;

  insert into private.owner_configs as c (owner_id, stripe_account_id, payouts_status)
  values (arg_owner_id, arg_stripe_account_id, 'pending')
  on conflict (owner_id) do update
    set
      stripe_account_id = coalesce(c.stripe_account_id, excluded.stripe_account_id),
      payouts_status = case
        when c.stripe_account_id is null then 'pending'
        else c.payouts_status
      end
  returning c.stripe_account_id into let_stripe_account_id;

  return let_stripe_account_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_payouts_status (
  arg_stripe_account_id text,
  arg_payouts_status    text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_owner_id text;
begin
  if arg_payouts_status not in ('pending', 'verified', 'restricted') then
    raise exception 'invalid payouts status %', arg_payouts_status
      using errcode = '22023';
  end if;

  update private.owner_configs as c
  set payouts_status = arg_payouts_status
  where c.stripe_account_id = arg_stripe_account_id
  returning c.owner_id into let_owner_id;

  return let_owner_id;
end;
$function$;

ALTER TABLE "private"."owner_configs"
  ADD CONSTRAINT "owner_configs_payouts_status_check" CHECK ((payouts_status = ANY (ARRAY['not_started'::text, 'pending'::text, 'verified'::text, 'restricted'::text])));

ALTER TABLE "private"."owner_configs"
  ADD CONSTRAINT "owner_configs_payouts_status_needs_account" CHECK (((payouts_status = 'not_started'::text) = (stripe_account_id IS NULL)));

ALTER TABLE "private"."owner_configs"
  ADD CONSTRAINT "owner_configs_stripe_account_id_format" CHECK ((stripe_account_id ~ '^acct_[0-9A-Za-z]+$'::text));

ALTER TABLE "private"."owner_configs"
  ADD CONSTRAINT "owner_configs_stripe_account_id_unique" UNIQUE (stripe_account_id);

REVOKE ALL ON FUNCTION "public"."owner_payout_account"(text, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."owner_payout_account"(text, uuid) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."set_owner_stripe_account_id"(text, uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."set_owner_stripe_account_id"(text, uuid, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."set_payouts_status"(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."set_payouts_status"(text, text) TO "postgres", "service_role";
