-- generate_secret: bearer tokens.
--
--   var_ak_9fK2mQ4pL7xR3nT8wY6zB1cD5eF0gH2jK4mN
--   |   |  |
--   |   |  40 random characters
--   |   2- or 3-letter kind
--   platform prefix
--
-- Kinds in use:
--   ak  agent key, invokes services and spends credits, capped by agent limits
--   sk  retired: the developer key, replaced by device tokens (dt)
--   dt  device token, the CLI's user token, one per signed-in machine
--   dc  device code, the CLI's handle on a pending varis login, single use
--   oac  OAuth authorisation code, single use, 5 minutes
--   oat  OAuth access token, an agent credential, 1 hour
--   ort  OAuth refresh token, rotated on every use
--   nt   notification token, lets a provider report on one invocation,
--        valid until an hour after it finishes
--
-- Different prefixes because the blast radius differs. A leaked agent key costs
-- at most one day's spend limit. A leaked device token can publish as its
-- developer until it is revoked.
-- Telling them apart at a glance in a log matters.
--
-- 40 characters rather than the 14 used for entity IDs. Entity IDs only need to
-- be unique. These need to resist guessing, and 40 characters from a 62
-- character alphabet is about 238 bits.
--
-- The var_xx_ shape is also what a secret scanner matches on. If a provider
-- commits one to a public repository, a scanner can find it, which it cannot do
-- for an unprefixed random string.

create function private.generate_secret(arg_kind text, arg_length integer default 64)
returns text
language plpgsql
volatile
set search_path = extensions, public
as $$
declare
  let_alphabet constant text :=
    '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  let_result text := '';
  let_bytes bytea;
  let_byte integer;
  let_i integer;
begin
  if arg_kind !~ '^[a-z]{2,3}$' then
    raise exception 'kind must be 2 or 3 lowercase letters, got %', arg_kind;
  end if;

  if arg_length < 24 then
    raise exception 'secret length must be at least 24, got %', arg_length;
  end if;

  while length(let_result) < arg_length loop
    let_bytes := extensions.gen_random_bytes(48);
    for let_i in 0..47 loop
      exit when length(let_result) >= arg_length;
      let_byte := get_byte(let_bytes, let_i);
      -- 248 is 4 * 62. Discarding 248 through 255 removes modulo bias.
      if let_byte < 248 then
        let_result := let_result || substr(let_alphabet, 1 + (let_byte % 62), 1);
      end if;
    end loop;
  end loop;

  return 'var_' || arg_kind || '_' || let_result;
end;
$$;

comment on function private.generate_secret(text, integer) is
  'Generates a bearer token, for example var_ak_9fK2mQ... Never stored in clear.';