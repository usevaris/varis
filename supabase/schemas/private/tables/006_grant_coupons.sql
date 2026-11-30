-- grant_coupons: credit handed out by hand, as an 8-character code.
--
-- A platform admin mints a coupon on /a/admin/f for a dollar amount and an
-- expiry, and shares the code. Whoever redeems it first, before it expires,
-- from the top-up modal, gets the credits
-- as a settled grant row on their owner. Anyone after that gets nothing: the
-- code is a bearer secret, and a coupon pays once.
--
-- In private, which the API does not expose. Only the security definer
-- functions in public/helpers/grant_coupons.sql read or write it. Row-level
-- security is on with no policy; that advisor warning stays on purpose.
--
-- ONE COUPON, ONE ROW, ONE TRANSACTION. Redeeming sets the four consumed
-- columns together, once, and transaction_id is unique, so no coupon can pay
-- twice even if a redeem slipped past the row lock.
--
-- The user columns keep the audit trail while those users exist. A deleted
-- account sets them null rather than block the deletion; the owner and the
-- transaction stay, because the ledger keeps them.
create table private.grant_coupons (
  id text primary key default private.generate_id('gcpn'),

  -- 8 characters of Crockford base32, uppercase. From
  -- private.generate_coupon_code.
  code text not null
    constraint grant_coupons_code_unique unique
    constraint grant_coupons_code_format check (code ~ '^[0-9A-HJKMNP-TV-Z]{8}$'),

  -- Whole cents, from $0.01 to the $100 cap. The cap also lives in
  -- GRANT_COUPON_MAX_CENTS in lib/constants.ts, which checks it first; this
  -- is the backstop.
  credits integer not null
    constraint grant_coupons_credits_range check (credits between 100 and 1000000)
    constraint grant_coupons_credits_whole_cents check (credits % 100 = 0),

  created_by_user_id uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),

  -- After this, the coupon no longer redeems. admin_mint_grant_coupon always
  -- sets it; null only on coupons minted before expiry existed, which never
  -- expire.
  expires_at timestamptz
    constraint grant_coupons_expires_after_created check (expires_at > created_at),

  consumed_by_user_id uuid references public.users (id) on delete set null,
  consumed_owner_id text references public.owners (id) on delete restrict,
  consumed_at timestamptz,
  transaction_id text
    constraint grant_coupons_transaction_unique unique
    references public.transactions (id) on delete restrict,

  -- Unconsumed, or consumed with every trace. consumed_by_user_id is left
  -- out because a deleted account nulls it.
  constraint grant_coupons_consumed_shape check (
    (consumed_owner_id is null and consumed_at is null and transaction_id is null)
    or (consumed_owner_id is not null and consumed_at is not null and transaction_id is not null)
  )
);

create index grant_coupons_created_at_idx
  on private.grant_coupons (created_at desc);

alter table private.grant_coupons enable row level security;

comment on table private.grant_coupons is
  'Credit coupons minted by platform admins. Each pays once, as a grant row; read and written only by the grant coupon functions.';
