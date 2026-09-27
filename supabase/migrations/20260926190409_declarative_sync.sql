SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.exchange_device_code (
  arg_device_code text
)
  RETURNS TABLE (
    outcome                  text,
    device_token             text,
    token_expires_at         timestamp with time zone,
    polling_interval_seconds integer
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'extensions', 'private', 'pg_temp'
  AS $function$
declare
  let_row public.device_authorisations;
  let_token text;
  let_token_expires_at timestamptz;
begin
  select * into let_row
  from public.device_authorisations as d
  where d.device_code_hash = private.hash_secret(arg_device_code)
  for update;

  if let_row.id is null then
    return query select 'invalid_grant', null::text, null::timestamptz, null::integer;
    return;
  end if;

  if let_row.status = 'consumed' then
    return query select 'invalid_grant', null::text, null::timestamptz, null::integer;
    return;
  end if;

  if let_row.status = 'denied' then
    return query select 'access_denied', null::text, null::timestamptz, null::integer;
    return;
  end if;

  -- Pending or approved but never collected: either way, too late.
  if now() >= let_row.expires_at then
    return query select 'expired_token', null::text, null::timestamptz, null::integer;
    return;
  end if;

  if let_row.status = 'pending' then
    if let_row.last_polled_at is not null
      and now() - let_row.last_polled_at
        < make_interval(secs => let_row.polling_interval_seconds)
    then
      update public.device_authorisations as d
      set polling_interval_seconds = d.polling_interval_seconds + 5,
          last_polled_at = now()
      where d.id = let_row.id;

      return query select 'slow_down', null::text, null::timestamptz,
        let_row.polling_interval_seconds + 5;
      return;
    end if;

    update public.device_authorisations as d
    set last_polled_at = now()
    where d.id = let_row.id;

    return query select 'authorization_pending', null::text,
      null::timestamptz, let_row.polling_interval_seconds;
    return;
  end if;

  -- Approved: mint the token, consume the handshake, hand the token over.
  -- 40 random characters from 62 is about 238 bits.
  let_token := private.generate_secret('dt', 40);

  insert into public.device_tokens as t (
    user_id, device_authorisation_id, token_hash, display_prefix, device_name
  )
  values (
    let_row.user_id,
    let_row.id,
    private.hash_secret(let_token),
    -- var_dt_ and six characters, the same length agent keys show.
    substr(let_token, 1, 13),
    let_row.device_name
  )
  returning t.expires_at into let_token_expires_at;

  update public.device_authorisations as d
  set status = 'consumed',
      consumed_at = now(),
      last_polled_at = now()
  where d.id = let_row.id;

  return query select 'approved', let_token, let_token_expires_at,
    let_row.polling_interval_seconds;
end;
$function$;

COMMENT ON FUNCTION "public"."exchange_device_code"(text) IS 'One poll of the varis login token endpoint. Returns an RFC 8628 outcome, and on approval a device token, exactly once.';

REVOKE ALL ON FUNCTION "public"."exchange_device_code"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."exchange_device_code"(text) TO "postgres", "service_role";
