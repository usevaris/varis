-- Grant coupons: minting and listing on /a/admin/f, redeeming from the top-up
-- modal. The table and why it exists: private/tables/006_grant_coupons.sql.
--
-- service_role only. Each function takes the acting user explicitly, because
-- the caller has no session and auth.uid() is null here. The server derives
-- it, and the owner, from the verified session, never from a request.
--
-- A redeemed coupon is a settled grant row with grant_reason 'coupon'. The
-- balances view already counts grants as credits, and admin_overview already
-- subtracts grants from outside spend, so coupon credit never passes for
-- paid traction.
--
-- plpgsql throughout, because private.grant_coupons loads after this file
-- and a plpgsql body isn't resolved until it runs. Every column reference is
-- qualified, as in platform_admin.sql.

-- Mints one coupon worth arg_credits that redeems until arg_expires_at, and
-- returns it. Platform admins only. The code is generated here, never
-- chosen, and retried on the rare collision with an existing one.
create or replace function public.admin_mint_grant_coupon (
  arg_user_id uuid,
  arg_credits integer,
  arg_expires_at timestamptz
)
returns table (
  id text,
  code text,
  credits integer,
  created_at timestamptz,
  expires_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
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
$$;

-- The newest arg_limit coupons, with who minted and who redeemed them.
-- Platform admins only.
create or replace function public.admin_grant_coupons (
  arg_user_id uuid,
  arg_limit integer
)
returns table (
  id text,
  code text,
  credits integer,
  created_at timestamptz,
  expires_at timestamptz,
  created_by_email text,
  consumed_at timestamptz,
  consumed_by_email text,
  consumed_owner_id text
)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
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
$$;

-- Redeems a coupon for the owner: one settled grant row, and the coupon
-- marked consumed, together or not at all. Returns the grant row and the
-- credits it added.
--
-- A wrong code and a used code raise the same error, so a caller can't
-- learn which codes exist. An expired code says so, because only someone
-- holding a real code can see it, and they deserve to know why it failed.
--
-- Locks the owner first, the same lock private.grant_first_action_credits
-- takes, so a coupon and a first action racing run one after the other: a
-- coupon first means no $2, the $2 first means both. Then locks the coupon,
-- so two owners racing for one code redeem it once.
create or replace function public.redeem_grant_coupon (
  arg_owner_id text,
  arg_user_id uuid,
  arg_code text
)
returns table (transaction_id text, credits integer)
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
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
$$;

comment on function public.admin_mint_grant_coupon (uuid, integer, timestamptz) is
  'Mints a grant coupon worth arg_credits that redeems until arg_expires_at. Platform admins only.';

comment on function public.admin_grant_coupons (uuid, integer) is
  'The newest grant coupons with who minted and redeemed them. Platform admins only.';

comment on function public.redeem_grant_coupon (text, uuid, text) is
  'Redeems a grant coupon for the owner as one settled grant row. Raises coupon_invalid for a wrong or used code, coupon_expired for an expired one.';
