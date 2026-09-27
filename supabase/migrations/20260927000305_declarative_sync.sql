SET local check_function_bodies = off;

DROP FUNCTION "public"."join_waitlist"(text);

ALTER TABLE "private"."waitlist"
  ADD COLUMN "country_code" text;

ALTER TABLE "private"."waitlist"
  ADD COLUMN "region" text;

ALTER TABLE "private"."waitlist"
  ADD COLUMN "city" text;

ALTER TABLE "private"."waitlist"
  ADD COLUMN "ip_hash" text NOT NULL;

ALTER TABLE "private"."waitlist"
  ADD COLUMN "created_at" timestamp WITH time zone NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.join_waitlist (
  arg_email        text,
  arg_ip_hash      text,
  arg_country_code text DEFAULT NULL::text,
  arg_region       text DEFAULT NULL::text,
  arg_city         text DEFAULT NULL::text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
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
$function$;

ALTER TABLE "private"."waitlist"
  ADD CONSTRAINT "waitlist_city_length" CHECK (((char_length(city) >= 1) AND (char_length(city) <= 128)));

ALTER TABLE "private"."waitlist"
  ADD CONSTRAINT "waitlist_country_code_format" CHECK ((country_code ~ '^[A-Z]{2}$'::text));

ALTER TABLE "private"."waitlist"
  ADD CONSTRAINT "waitlist_ip_hash_format" CHECK ((ip_hash ~ '^[0-9a-f]{64}$'::text));

ALTER TABLE "private"."waitlist"
  ADD CONSTRAINT "waitlist_region_format" CHECK ((region ~ '^[A-Z0-9]{1,3}$'::text));

CREATE INDEX waitlist_created_at_idx ON private.waitlist USING btree (created_at);

CREATE INDEX waitlist_ip_hash_recent_idx ON private.waitlist USING btree (ip_hash, created_at);

COMMENT ON FUNCTION "public"."join_waitlist"(text, text, text, text, text) IS 'Adds an email to private.waitlist, with location, within rate limits. Returns rate_limited, already_listed, joined, or joined_quiet.';

COMMENT ON TABLE "private"."waitlist" IS 'Waitlist sign-ups from the marketing page, with where they came from. Written only through public.join_waitlist.';

REVOKE ALL ON FUNCTION "public"."join_waitlist"(text, text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."join_waitlist"(text, text, text, text, text) TO "postgres", "service_role";
