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
-- Add a column when the step that needs it ships: stripe_connect_account_id
-- with Connect onboarding (M5), top-up limits and verification post-MVP.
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

  created_at timestamptz not null default now()
);

alter table private.owner_configs enable row level security;
