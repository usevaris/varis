-- generate_user_code: the code a developer types at usevaris.com/a/authorisation/device.
--
--   WDJBMJHT, shown by the CLI as WDJB-MJHT
--
-- Eight characters from RFC 8628's base-20 alphabet, section 6.1: consonants
-- only, so a code cannot spell a word, and no digits, so 0 and O never meet.
-- 20^8 is about 2.6e10 codes. That is low for a secret and fine here: a code
-- lives 10 minutes, and guessing one only offers someone else's approval page
-- to an attacker who must already be signed in to approve it.
--
-- Returned normalized: uppercase, no dash. The dash is display only.

create function private.generate_user_code()
returns text
language plpgsql
volatile
set search_path = extensions, public
as $$
declare
  let_alphabet constant text := 'BCDFGHJKLMNPQRSTVWXZ';
  let_code_length constant integer := 8;
  let_result text := '';
  let_bytes bytea;
  let_byte integer;
  let_i integer;
begin
  while length(let_result) < let_code_length loop
    let_bytes := extensions.gen_random_bytes(16);
    for let_i in 0..15 loop
      exit when length(let_result) >= let_code_length;
      let_byte := get_byte(let_bytes, let_i);
      -- 240 is 12 * 20. Discarding 240 through 255 removes modulo bias, so
      -- every character in the alphabet is equally likely.
      if let_byte < 240 then
        let_result := let_result || substr(let_alphabet, 1 + (let_byte % 20), 1);
      end if;
    end loop;
  end loop;

  return let_result;
end;
$$;

comment on function private.generate_user_code() is
  'Generates an RFC 8628 base-20 user code, for example WDJBMJHT. Displayed as WDJB-MJHT.';
