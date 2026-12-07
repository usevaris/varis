-- The two fees on every sale, services and skills alike. The only place
-- either rate lives. Integer arithmetic end to end.
--
--   buyer fee      2.5% of the price, paid by the buyer on top of it.
--   provider fee   10% of the price, kept from what the provider earns.
--
-- A $10 sale charges the buyer $10.25, settles $9 to the provider, and
-- leaves Varis $1.25. The buyer fee covers most of Stripe's top-up cost; the
-- provider fee covers Connect and payout costs, and is the margin.
--
-- Both are fixed when the money moves, never re-read later: the hold records
-- the buyer fee, and the earning records the provider fee, so a later rate
-- change never touches a row already written.
--
-- Credits in, credits out. Integer division rounds a fractional credit down,
-- so nobody pays for a fraction the ledger can't record: the buyer fee on a
-- 1 cent price (100 credits) is 2 credits, not 2.5. The provider fee is
-- always exact, because prices are whole cents, multiples of 100 credits.
--
-- The bigint cast matters: price * 25 overflows a 32-bit integer at around
-- 86 million credits ($8,600), which a skill can be priced at.

create or replace function private.buyer_fee_credits (arg_price_credits integer)
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
  select (arg_price_credits::bigint * 25 / 1000)::integer;
$$;

comment on function private.buyer_fee_credits is
  'The buyer fee on a price in credits: 2.5%, rounded down to the whole credit.';

create or replace function private.provider_fee_credits (arg_price_credits integer)
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
  select (arg_price_credits::bigint * 10 / 100)::integer;
$$;

comment on function private.provider_fee_credits is
  'The provider fee on a price in credits: 10%, rounded down to the whole credit.';
