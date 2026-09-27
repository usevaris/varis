SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."create_device_authorisation"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."create_device_authorisation"(text) FROM "authenticated";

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
$function$;
