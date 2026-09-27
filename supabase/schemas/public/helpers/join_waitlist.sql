-- join_waitlist: adds an email to private.waitlist, within rate limits.
--
-- Returns one of:
--
--   rate_limited    this visitor has made too many sign-ups recently;
--                   nothing is written
--   already_listed  the email was already on the list; send nothing
--   joined          new, and under the hourly send cap; send the
--                   acknowledgement
--   joined_quiet    new, but the hourly send cap is reached; the email is
--                   listed, and no acknowledgement goes out
--
-- The caller sends the acknowledgement only on 'joined', so each address gets
-- at most one, and everyone together gets at most let_send_cap an hour.
--
-- Both limits count rows in private.waitlist itself, so only new sign-ups
-- count. A repeat sign-up with a listed email isn't counted, and costs
-- nothing: it writes nothing and sends nothing.
--
-- arg_ip_hash is an HMAC of the visitor's IP, computed by the server action;
-- this function never sees the address. The location arguments come from
-- Vercel's geolocation headers. One that doesn't look right is stored as
-- null rather than failing the sign-up, because the visitor didn't write it.
--
-- The count-then-insert is not atomic, so concurrent requests can overshoot a
-- limit by a few. These limits blunt floods; they are not quotas.
--
-- Security definer because it writes to private. Granted to service_role
-- only.
create function public.join_waitlist(
  arg_email text,
  arg_ip_hash text,
  arg_country_code text default null,
  arg_region text default null,
  arg_city text default null
)
returns text
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  -- New sign-ups one visitor may make per window.
  let_ip_limit constant integer := 5;
  let_ip_window constant interval := interval '10 minutes';
  -- Acknowledgement emails everyone together may trigger per hour.
  let_send_cap constant integer := 100;

  let_email text := lower(trim(arg_email));
  let_country_code text := upper(trim(arg_country_code));
  let_region text := upper(trim(arg_region));
  let_city text := nullif(left(trim(arg_city), 128), '');
  let_recent_sends integer;
  let_id bigint;
begin
  if let_email is null
    or char_length(let_email) > 254
    or let_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  then
    raise exception 'invalid_email' using errcode = '22023';
  end if;

  if arg_ip_hash is null or arg_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_ip_hash' using errcode = '22023';
  end if;

  if let_country_code !~ '^[A-Z]{2}$' then let_country_code := null; end if;
  if let_region !~ '^[A-Z0-9]{1,3}$' then let_region := null; end if;

  if (
    select count(*) from private.waitlist as w
    where w.ip_hash = arg_ip_hash
      and w.created_at > now() - let_ip_window
  ) >= let_ip_limit then
    return 'rate_limited';
  end if;

  -- Counted before the insert, so this sign-up isn't counting against itself.
  select count(*) into let_recent_sends
  from private.waitlist as w
  where w.created_at > now() - interval '1 hour';

  insert into private.waitlist (email, country_code, region, city, ip_hash)
  values (let_email, let_country_code, let_region, let_city, arg_ip_hash)
  on conflict (email) do nothing
  returning id into let_id;

  if let_id is null then
    return 'already_listed';
  end if;

  if let_recent_sends >= let_send_cap then
    return 'joined_quiet';
  end if;

  return 'joined';
end;
$$;

comment on function public.join_waitlist(text, text, text, text, text) is
  'Adds an email to private.waitlist, with location, within rate limits. Returns rate_limited, already_listed, joined, or joined_quiet.';
