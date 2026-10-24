-- The buyer fee: what Varis adds to a service's price on every paid call.
-- Integer arithmetic end to end.
--
-- 5% of the price, paid by the buyer on top of it. The provider keeps the
-- whole price. The hold charges price + fee and records both, so a later rate
-- change never touches a call already in flight.
--
-- Prices are whole cents, 100 credits each, so 5% is always a whole number of
-- credits. A price that isn't whole cents is a bug upstream, and rounding it
-- away here would make the charge disagree with the price discovery showed,
-- so it raises instead.
--
-- The bigint cast matters: price * 5 overflows a 32-bit integer at around
-- 430 million credits, which no price reaches today but costs nothing to rule
-- out.
create or replace function private.fee_credits (arg_price_credits integer)
returns integer
language plpgsql
immutable
set search_path = public, pg_temp
as $$
begin
  if arg_price_credits % 100 <> 0 then
    raise exception 'price_not_whole_cents'
      using errcode = '22023',
            detail = format('%s credits.', arg_price_credits);
  end if;

  return (arg_price_credits::bigint * 5 / 100)::integer;
end;
$$;

comment on function private.fee_credits is
  'The buyer fee on a price: 5%, exact, because prices are whole cents.';
