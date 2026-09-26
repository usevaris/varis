-- exchange_device_code: one poll of the token endpoint behind `varis login`.
--
-- Called by POST /v1/cli/device/token every `interval` seconds until it
-- returns a token or a final answer. Outcomes are RFC 8628's error codes,
-- section 3.5, so the route passes them through unchanged:
--
--   authorization_pending  nobody has approved or denied yet; poll again
--   slow_down              polled sooner than the interval; the interval
--                          grows by 5 seconds and the answer says so
--   access_denied          the developer denied it; stop
--   expired_token          past expires_at; stop and run varis login again
--   invalid_grant          no such device code, or it was already exchanged
--   approved               here is the token, exactly once
--
-- The row is locked for the whole call, so two polls racing on an approved
-- handshake cannot both collect a token: the second waits, then sees
-- consumed and gets invalid_grant.
--
-- slow_down applies only while pending. Once a developer approves, the next
-- poll collects the token however soon it comes, rather than making them wait
-- out a penalty.
--
-- Granted to service_role only. Security definer because it reaches private.

create function public.exchange_device_code(arg_device_code text)
returns table (
  outcome text,
  device_token text,
  token_expires_at timestamptz,
  polling_interval_seconds integer
)
language plpgsql
volatile
security definer
set search_path = public, extensions, private, pg_temp
as $$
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
$$;

comment on function public.exchange_device_code(text) is
  'One poll of the varis login token endpoint. Returns an RFC 8628 outcome, and on approval a device token, exactly once.';
