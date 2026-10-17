-- owner_configs: what Varis decides about an owner, and its handles on
-- outside systems. One row per owner, created the first time a value is set.
--
-- Everything here is out of the owner's hands. A member can rename their
-- owner; they can't choose which Stripe customer is charged, which connected
-- account is paid, or how much they may top up. So none of it lives on
-- public.owners, which members can update and which signed-in users can
-- partly read.
--
-- In private, which the API does not expose. service_role has no rights here
-- either: the only way in is a security definer function in public, which
-- checks membership itself.
--
-- Add a column when the step that needs it ships: top-up limits and
-- verification post-MVP.
create table private.owner_configs (
  owner_id text primary key
    references public.owners (id) on delete cascade,

  -- The Stripe customer that holds the owner's saved cards. Write-once: set
  -- on the first top-up from the dashboard, never replaced, so nothing can
  -- point an owner at someone else's cards.
  stripe_customer_id text
    constraint owner_configs_stripe_customer_id_unique unique
    constraint owner_configs_stripe_customer_id_format
      check (stripe_customer_id ~ '^cus_[0-9A-Za-z]+$'),

  -- The Stripe connected account that receives the owner's payouts.
  -- Write-once for the same reason as the customer: nothing can redirect an
  -- owner's earnings to someone else's account.
  stripe_account_id text
    constraint owner_configs_stripe_account_id_unique unique
    constraint owner_configs_stripe_account_id_format
      check (stripe_account_id ~ '^acct_[0-9A-Za-z]+$'),

  -- Where that account stands with Stripe. Only Stripe moves it, through the
  -- webhook or a read when the provider returns from onboarding.
  --   'not_started'  no connected account yet
  --   'pending'      onboarding unfinished, or Stripe is still verifying
  --   'verified'     the account can receive transfers
  --   'restricted'   Stripe has blocked transfers until something is fixed
  payouts_status text not null default 'not_started'
    constraint owner_configs_payouts_status_check
      check (payouts_status in ('not_started', 'pending', 'verified', 'restricted')),

  -- The connected account's country, ISO 3166-1 alpha-2, uppercase, as
  -- Stripe reports it. The transfer job pays only countries in
  -- lib/payments/payout-countries.ts. Write-once: an account's country never
  -- changes. Null until the first read from Stripe after onboarding starts.
  payout_country text
    constraint owner_configs_payout_country_format
      check (payout_country ~ '^[A-Z]{2}$'),

  created_at timestamptz not null default now(),

  -- A country describes an account, so there must be one.
  constraint owner_configs_payout_country_needs_account
    check (payout_country is null or stripe_account_id is not null),

  -- A status other than not_started describes an account, so there must be
  -- one; and once there is one, it has a status.
  constraint owner_configs_payouts_status_needs_account
    check ((payouts_status = 'not_started') = (stripe_account_id is null))
);

alter table private.owner_configs enable row level security;
