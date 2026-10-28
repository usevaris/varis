SET local check_function_bodies = off;

DROP FUNCTION "public"."admin_grant_coupons"(uuid, integer);

DROP FUNCTION "public"."admin_mint_grant_coupon"(uuid, integer);

ALTER TABLE "private"."grant_coupons"
  ADD COLUMN "expires_at" timestamp WITH time zone;

CREATE OR REPLACE FUNCTION public.admin_grant_coupons (
  arg_user_id uuid,
  arg_limit   integer
)
  RETURNS TABLE (
    id                text,
    code              text,
    credits           integer,
    created_at        timestamp with time zone,
    expires_at        timestamp with time zone,
    created_by_email  text,
    consumed_at       timestamp with time zone,
    consumed_by_email text,
    consumed_owner_id text
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
begin
  perform private.require_platform_admin(arg_user_id);

  return query
  select
    c.id,
    c.code,
    c.credits,
    c.created_at,
    c.expires_at,
    creator.email,
    c.consumed_at,
    consumer.email,
    c.consumed_owner_id
  from private.grant_coupons as c
  left join public.users as creator on creator.id = c.created_by_user_id
  left join public.users as consumer on consumer.id = c.consumed_by_user_id
  order by c.created_at desc
  limit greatest(arg_limit, 0);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_mint_grant_coupon (
  arg_user_id    uuid,
  arg_credits    integer,
  arg_expires_at timestamp with time zone
)
  RETURNS TABLE (
    id         text,
    code       text,
    credits    integer,
    created_at timestamp with time zone,
    expires_at timestamp with time zone
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_coupon private.grant_coupons;
begin
  perform private.require_platform_admin(arg_user_id);

  if arg_credits is null or arg_credits < 100 or arg_credits > 1000000
    or arg_credits % 100 <> 0 then
    raise exception 'coupon_credits_out_of_range' using errcode = '22023';
  end if;

  if arg_expires_at is null or arg_expires_at <= now() then
    raise exception 'coupon_expiry_not_in_future' using errcode = '22023';
  end if;

  loop
    insert into private.grant_coupons (code, credits, created_by_user_id, expires_at)
    values (private.generate_coupon_code(), arg_credits, arg_user_id, arg_expires_at)
    -- By constraint name: the output column code would make (code) ambiguous.
    on conflict on constraint grant_coupons_code_unique do nothing
    returning * into let_coupon;

    exit when let_coupon.id is not null;
  end loop;

  return query
  select let_coupon.id, let_coupon.code, let_coupon.credits, let_coupon.created_at,
    let_coupon.expires_at;
end;
$function$;

CREATE OR REPLACE FUNCTION public.redeem_grant_coupon (
  arg_owner_id text,
  arg_user_id  uuid,
  arg_code     text
)
  RETURNS TABLE (
    transaction_id text,
    credits        integer
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_coupon private.grant_coupons;
  let_transaction_id text;
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  perform 1 from public.owners as o where o.id = arg_owner_id for update;

  select * into let_coupon
  from private.grant_coupons as c
  where c.code = arg_code
  for update;

  if let_coupon.id is null or let_coupon.consumed_at is not null then
    raise exception 'coupon_invalid' using errcode = 'P0002';
  end if;

  if let_coupon.expires_at <= now() then
    raise exception 'coupon_expired' using errcode = 'P0002';
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, status, completed_at, grant_reason
  )
  values (
    arg_owner_id, 'grant', let_coupon.credits, 'settled', now(), 'coupon'
  )
  returning public.transactions.id into let_transaction_id;

  update private.grant_coupons as c
  set consumed_by_user_id = arg_user_id,
      consumed_owner_id = arg_owner_id,
      consumed_at = now(),
      transaction_id = let_transaction_id
  where c.id = let_coupon.id;

  return query select let_transaction_id, let_coupon.credits;
end;
$function$;

ALTER TABLE "private"."grant_coupons"
  ADD CONSTRAINT "grant_coupons_expires_after_created" CHECK ((expires_at > created_at));

COMMENT ON FUNCTION "public"."admin_grant_coupons"(uuid, integer) IS 'The newest grant coupons with who minted and redeemed them. Platform admins only.';

COMMENT ON FUNCTION "public"."admin_mint_grant_coupon"(uuid, integer, timestamp with time zone) IS 'Mints a grant coupon worth arg_credits that redeems until arg_expires_at. Platform admins only.';

COMMENT ON FUNCTION "public"."redeem_grant_coupon"(text, uuid, text) IS 'Redeems a grant coupon for the owner as one settled grant row. Raises coupon_invalid for a wrong or used code, coupon_expired for an expired one.';

REVOKE ALL ON FUNCTION "public"."admin_grant_coupons"(uuid, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_grant_coupons"(uuid, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."admin_mint_grant_coupon"(uuid, integer, timestamp WITH time zone) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_mint_grant_coupon"(uuid, integer, timestamp WITH time zone) TO "postgres", "service_role";
