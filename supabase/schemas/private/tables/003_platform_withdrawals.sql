-- platform_withdrawals: money Varis paid out of its own Stripe balance to the
-- Ojehs bank account.
--
-- Top-ups are customers' money until spent, and accrued earnings are
-- providers'. Only settled fees are Varis's, and this table is how much of
-- those has already left. platform_position subtracts it to say what may
-- still be withdrawn.
--
-- Append-only, one row per payout event. A payout that Stripe marks paid and
-- the bank later returns gets a second row, kind 'failed', and stops counting
-- as withdrawn. Nothing is updated in place.
--
-- In private: only record_platform_payout writes here, and only
-- platform_position reads.
create table private.platform_withdrawals (
  id bigint generated always as identity primary key,

  -- Stripe's payout ID. One 'paid' and at most one 'failed' row each, so a
  -- redelivered webhook records nothing new.
  stripe_payout_id text not null
    constraint platform_withdrawals_payout_id_format
      check (stripe_payout_id ~ '^po_[0-9A-Za-z]+$'),

  kind text not null
    constraint platform_withdrawals_kind_valid check (kind in ('paid', 'failed')),

  -- Credits, like every amount the database stores: the caller converts
  -- Stripe's cents before recording the payout. Money is integers.
  amount_credits bigint not null
    constraint platform_withdrawals_amount_positive check (amount_credits > 0),

  -- When Stripe says it happened, from the event, not when the webhook ran.
  occurred_at timestamptz not null,
  recorded_at timestamptz not null default now(),

  constraint platform_withdrawals_one_per_kind unique (stripe_payout_id, kind)
);

alter table private.platform_withdrawals enable row level security;
