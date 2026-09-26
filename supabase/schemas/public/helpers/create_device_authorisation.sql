-- create_device_authorisation: starts `varis login`.
--
-- Called by POST /v1/cli/device/code, which is unauthenticated: the developer
-- has no token yet, which is the point. Creates a pending handshake and
-- returns the only copy of the device code. The table stores its hash.
--
-- The user code is retried on a collision with another pending handshake, the
-- only unique constraint a fresh code can hit. Five attempts at 20^8 codes
-- fail only if the table is full of pending rows, which is an attack, and the
-- caller gets an error instead of a loop.
--
-- A device name over 128 characters is truncated, not rejected. The CLI reads
-- it from the machine's hostname, which the developer did not choose for us,
-- so failing their sign-in over it would punish them for something outside
-- their control. Blank is still an error: that is a broken client.
--
-- Granted to service_role only. Security definer because it reaches private.

create function public.create_device_authorisation(arg_device_name text)
returns table (
  device_code text,
  user_code text,
  expires_at timestamptz,
  polling_interval_seconds integer
)
language plpgsql
volatile
security definer
set search_path = public, extensions, private, pg_temp
as $$
declare
  let_device_name text := trim(arg_device_name);
  let_device_code text;
  let_user_code text;
  let_expires_at timestamptz;
  let_interval integer;
  let_attempt integer;
begin
  if let_device_name is null or let_device_name = '' then
    raise exception 'device_name is required' using errcode = '22023';
  end if;

  -- Trimmed again after the cut, so it never ends in a space.
  let_device_name := trim(left(let_device_name, 128));

  -- 40 random characters from 62 is about 238 bits. The CLI sends it back on
  -- every poll, and it is the only thing that can collect the token.
  let_device_code := private.generate_secret('dc', 40);

  for let_attempt in 1..5 loop
    let_user_code := private.generate_user_code();

    begin
      -- Qualified, because RETURNS TABLE makes user_code, expires_at, and
      -- polling_interval_seconds plpgsql variables too.
      insert into public.device_authorisations as d (
        device_code_hash, user_code, device_name
      )
      values (
        private.hash_secret(let_device_code), let_user_code, let_device_name
      )
      returning d.expires_at, d.polling_interval_seconds
      into let_expires_at, let_interval;

      return query
        select let_device_code, let_user_code, let_expires_at, let_interval;
      return;
    exception when unique_violation then
      -- A pending handshake already holds this user code. Draw another.
      continue;
    end;
  end loop;

  raise exception 'could not allocate a user code' using errcode = 'P0001';
end;
$$;

comment on function public.create_device_authorisation(text) is
  'Starts varis login: creates a pending device authorisation and returns the device code, its only copy.';
