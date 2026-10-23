-- The platform's take. Integer arithmetic end to end.

-- floor, not round. Rounding up takes a credit the provider earned; flooring
-- leaves the fraction with them. Over many calls the platform loses a
-- negligible amount and never owes anyone an explanation.
--
-- The bigint cast matters: gross * 10000 overflows a 32-bit integer at around
-- 215,000 credits, which is $21.50 and entirely reachable.
--
-- least() caps the fee at the gross so a misconfigured rate above 10000 bps
-- cannot produce a negative earning.
create or replace function private.fee_credits (arg_gross_credits integer)
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
  select greatest(
    0,
    least(
      arg_gross_credits,
      (arg_gross_credits::bigint * 10 / 100)::integer
    )
  );
$$;

comment on function private.fee_credits is
  'Fee on a gross amount, floored so the fraction stays with the provider.';