-- generate_coupon_code: the code someone types into the top-up modal.
--
--   7KQ2MZ9D
--
-- Eight characters from Crockford's base32 alphabet: 0-9 and A-Z without I,
-- L, O, and U, so 0 never meets O and 1 never meets I or L. 32^8 is about
-- 1.1e12 codes, and redeem attempts are rate-limited per user (grantCoupon
-- in lib/rate-limit.ts), so guessing an open code is out of reach.
--
-- Returned uppercase. lib/payments/grant-coupons.ts reads O as 0 and I or L
-- as 1, as Crockford's decoding does, so a misread code still redeems.
--
-- Does not check uniqueness. public.admin_mint_grant_coupon retries on the
-- unique constraint.

create function private.generate_coupon_code()
returns text
language plpgsql
volatile
set search_path = extensions, public
as $$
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
$$;

comment on function private.generate_coupon_code() is
  'Generates an 8-character Crockford base32 grant coupon code, for example 7KQ2-MZ9D.';
