-- generate_id: prefixed, human-readable entity identifiers.
--
--   var_srvc_A7xK9mQ2pL4tRs
--   |   |    |
--   |   |    14 random characters, case sensitive, 0-9 A-Z a-z
--   |   4-character entity code
--   platform prefix
--
-- Type goes at the front so `id like 'var_srvc_%'` uses the index as a range
-- scan. A suffix would force a full table scan.
--
-- These IDs travel into service manifests, MCP configs, provider logs, and
-- support conversations. Seeing the prefix tells you what you are holding
-- without a lookup, which is the whole reason to pay the extra bytes over a
-- uuid.
--
-- Deliberately no timestamp component. Encoding creation time would leak the
-- platform's growth rate through public manifests, and partitioning the space
-- by hour makes collisions more likely rather than less.
--
-- Collision odds at 14 characters: 62^14 is about 1.2e25 combinations. One
-- billion rows in a single table gives roughly a 1 in 25 million chance of a
-- single collision, which the primary key would reject anyway. Change
-- let_id_length below if you want more margin.

create function private.generate_id(arg_entity text)
returns text
language plpgsql
volatile
set search_path = extensions, public
as $$
declare
  let_alphabet constant text :=
    '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  let_id_length constant integer := 14;
  let_result text := '';
  let_bytes bytea;
  let_byte integer;
  let_i integer;
begin
  if arg_entity !~ '^[a-z]{4}$' then
    raise exception
      'entity code must be exactly 4 lowercase letters, got %', arg_entity;
  end if;

  while length(let_result) < let_id_length loop
    let_bytes := extensions.gen_random_bytes(24);
    for let_i in 0..23 loop
      exit when length(let_result) >= let_id_length;
      let_byte := get_byte(let_bytes, let_i);
      -- 248 is 4 * 62. Discarding 248 through 255 removes modulo bias, so
      -- every character in the alphabet is equally likely.
      if let_byte < 248 then
        let_result := let_result || substr(let_alphabet, 1 + (let_byte % 62), 1);
      end if;
    end loop;
  end loop;

  return 'var_' || arg_entity || '_' || let_result;
end;
$$;

comment on function private.generate_id(text) is
  'Generates a prefixed entity ID, for example var_ownr_A7xK9mQ2pL4tRs.';

-- Entity codes in use. Keep this list current, because the code is the only
-- thing distinguishing one ID from another in a log.
--
--   ownr  owners
--   memb  members
--   srvc  services
--   agnt  agents
--   akey  api keys
--   trxn  transactions
--   ldgr  ledger entries
--   dvau  device authorizations, the varis login handshake
--   dvtk  device tokens, one per signed-in CLI machine
--   gcpn  grant coupons
--
-- users are not listed. They carry the uuid from auth.users, which Supabase
-- owns.

grant execute on function private.generate_id(text) to authenticated, service_role;