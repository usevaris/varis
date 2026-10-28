SET local check_function_bodies = off;

DROP INDEX "public"."transactions_one_grant_per_owner_idx";

ALTER TABLE "public"."transactions"
  DROP CONSTRAINT "transactions_grant_reason_shape";

CREATE TABLE "private"."grant_coupons" (
  "code"                text                     NOT NULL,
  "credits"             integer                  NOT NULL,
  "created_by_user_id"  uuid,
  "created_at"          timestamp with time zone NOT NULL DEFAULT now(),
  "consumed_by_user_id" uuid,
  "consumed_owner_id"   text,
  "consumed_at"         timestamp with time zone,
  "transaction_id"      text,
  CONSTRAINT "grant_coupons_code_format" CHECK ((code ~ '^[0-9A-HJKMNP-TV-Z]{8}$'::text)),
  CONSTRAINT "grant_coupons_code_unique" UNIQUE (code),
  CONSTRAINT "grant_coupons_consumed_shape" CHECK ((((consumed_owner_id IS NULL) AND (consumed_at IS NULL) AND (transaction_id IS NULL)) OR ((consumed_owner_id IS
    NOT NULL) AND (consumed_at IS NOT NULL) AND (transaction_id IS NOT NULL)))),
  CONSTRAINT "grant_coupons_credits_range" CHECK (((credits >= 100) AND (credits <= 1000000))),
  CONSTRAINT "grant_coupons_credits_whole_cents" CHECK (((credits % 100) = 0)),
  CONSTRAINT "grant_coupons_transaction_unique" UNIQUE (transaction_id),
  "id"                  text                     NOT NULL DEFAULT private.generate_id('gcpn'::text),
  CONSTRAINT "grant_coupons_pkey" PRIMARY KEY (id)
);

ALTER TABLE "private"."grant_coupons"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.generate_coupon_code()
  RETURNS text
  LANGUAGE plpgsql
  SET search_path TO 'extensions', 'public'
  AS $function$
declare
  let_alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let_code_length constant integer := 8;
  let_bytes bytea := extensions.gen_random_bytes(let_code_length);
  let_result text := '';
  let_i integer;
begin
  -- 256 is 8 * 32, so byte % 32 has no modulo bias and no byte is discarded.
  for let_i in 0..let_code_length - 1 loop
    let_result := let_result || substr(let_alphabet, 1 + (get_byte(let_bytes, let_i) % 32), 1);
  end loop;

  return let_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_grant_coupons (
  arg_user_id uuid,
  arg_limit   integer
)
  RETURNS TABLE (
    id                text,
    code              text,
    credits           integer,
    created_at        timestamp with time zone,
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
  arg_user_id uuid,
  arg_credits integer
)
  RETURNS TABLE (
    id         text,
    code       text,
    credits    integer,
    created_at timestamp with time zone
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

  loop
    insert into private.grant_coupons (code, credits, created_by_user_id)
    values (private.generate_coupon_code(), arg_credits, arg_user_id)
    -- By constraint name: the output column code would make (code) ambiguous.
    on conflict on constraint grant_coupons_code_unique do nothing
    returning * into let_coupon;

    exit when let_coupon.id is not null;
  end loop;

  return query
  select let_coupon.id, let_coupon.code, let_coupon.credits, let_coupon.created_at;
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
  ADD CONSTRAINT "grant_coupons_consumed_by_user_id_fkey" FOREIGN KEY (consumed_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE "private"."grant_coupons"
  ADD CONSTRAINT "grant_coupons_consumed_owner_id_fkey" FOREIGN KEY (consumed_owner_id) REFERENCES public.owners(id) ON DELETE RESTRICT;

ALTER TABLE "private"."grant_coupons"
  ADD CONSTRAINT "grant_coupons_created_by_user_id_fkey" FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE "private"."grant_coupons"
  ADD CONSTRAINT "grant_coupons_transaction_id_fkey" FOREIGN KEY (transaction_id) REFERENCES public.transactions(id) ON DELETE RESTRICT;

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_grant_reason_shape" CHECK (
CASE
    WHEN (transaction_type = 'grant'::text) THEN
      ((grant_reason IS NULL) OR (grant_reason = ANY (ARRAY['first_publish'::text, 'first_top_up'::text, 'first_invocation'::text, 'coupon'::text])))
    ELSE (grant_reason IS NULL)
END);

CREATE INDEX grant_coupons_created_at_idx ON private.grant_coupons USING btree (created_at DESC);

CREATE UNIQUE INDEX transactions_one_grant_per_owner_idx ON public.transactions USING btree (owner_id)
  WHERE ((transaction_type = 'grant'::text) AND (grant_reason IS DISTINCT FROM 'coupon'::text));

COMMENT ON FUNCTION "private"."generate_coupon_code"() IS 'Generates an 8-character Crockford base32 grant coupon code, for example 7KQ2-MZ9D.';

COMMENT ON FUNCTION "public"."admin_grant_coupons"(uuid, integer) IS 'The newest grant coupons with who minted and redeemed them. Platform admins only.';

COMMENT ON FUNCTION "public"."admin_mint_grant_coupon"(uuid, integer) IS 'Mints a grant coupon worth arg_credits. Platform admins only.';

COMMENT ON FUNCTION "public"."redeem_grant_coupon"(text, uuid, text) IS 'Redeems a grant coupon for the owner as one settled grant row. Raises coupon_invalid for a wrong or used code.';

COMMENT ON TABLE "private"."grant_coupons" IS 'Credit coupons minted by platform admins. Each pays once, as a grant row; read and written only by the grant coupon functions.';

REVOKE ALL ON FUNCTION "private"."generate_coupon_code"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."generate_coupon_code"() TO "postgres";

REVOKE ALL ON FUNCTION "public"."admin_grant_coupons"(uuid, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_grant_coupons"(uuid, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."admin_mint_grant_coupon"(uuid, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_mint_grant_coupon"(uuid, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."redeem_grant_coupon"(text, uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."redeem_grant_coupon"(text, uuid, text) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "private"."grant_coupons" TO "postgres";
