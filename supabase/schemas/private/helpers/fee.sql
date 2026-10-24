-- The buyer fee: what Varis adds to a service's price on every paid call.
-- Integer arithmetic end to end.
--
-- 5% of the price, paid by the buyer on top of it. The provider keeps the
-- whole price. The hold charges price + fee and records both, so a later rate
-- change never touches a call already in flight.
--
-- Credits in, credits out. Integer division rounds a fractional credit down,
-- so the buyer never pays for a fraction Varis can't record: 5% of 150 credits
-- is 7, not 7.5. Every price gets a fee, so no service can make discovery or
-- the hold fail here.
--
-- The bigint cast matters: price * 5 overflows a 32-bit integer at around
-- 430 million credits, which no price reaches today but costs nothing to rule
-- out.
create or replace function private.fee_credits (arg_price_credits integer)
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
  select (arg_price_credits::bigint * 5 / 100)::integer;
$$;

comment on function private.fee_credits is
  'The buyer fee on a price in credits: 5%, rounded down to the whole credit.';
