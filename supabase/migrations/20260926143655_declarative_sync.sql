SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION private.generate_user_code()
  RETURNS text
  LANGUAGE plpgsql
  SET search_path TO 'extensions', 'public'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.create_device_authorisation (
  arg_device_name text
)
  RETURNS TABLE (
    device_code              text,
    user_code                text,
    expires_at               timestamp with time zone,
    polling_interval_seconds integer
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'extensions', 'private', 'pg_temp'
  AS $function$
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

  if char_length(let_device_name) > 128 then
    raise exception 'device_name must be at most 128 characters'
      using errcode = '22023';
  end if;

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
$function$;

COMMENT ON COLUMN "public"."device_authorisations"."user_code" IS 'Normalised: uppercase, no dash. The CLI displays it as XXXX-XXXX.';

COMMENT ON FUNCTION "private"."generate_user_code"() IS 'Generates an RFC 8628 base-20 user code, for example WDJBMJHT. Displayed as WDJB-MJHT.';

COMMENT ON FUNCTION "public"."create_device_authorisation"(text) IS 'Starts varis login: creates a pending device authorisation and returns the device code, its only copy.';

COMMENT ON TABLE "public"."device_authorisations" IS 'RFC 8628 device authorisation handshake behind varis login. Short-lived; expiry comes from expires_at.';

REVOKE ALL ON FUNCTION "private"."generate_user_code"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."generate_user_code"() TO "postgres";

REVOKE ALL ON FUNCTION "public"."create_device_authorisation"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."create_device_authorisation"(text) TO "postgres", "service_role";
