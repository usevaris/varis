SET local check_function_bodies = off;

CREATE TABLE "private"."rate_limit_windows" (
  "bucket"       text                     NOT NULL,
  "window_start" timestamp with time zone NOT NULL,
  "hits"         integer                  NOT NULL DEFAULT 1,
  CONSTRAINT "rate_limit_windows_bucket_length" CHECK (((char_length(bucket) >= 1) AND (char_length(bucket) <= 200))),
  CONSTRAINT "rate_limit_windows_hits_positive" CHECK ((hits > 0)),
  CONSTRAINT "rate_limit_windows_pkey" PRIMARY KEY (bucket, window_start)
);

ALTER TABLE "private"."rate_limit_windows"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.hit_rate_limit_at (
  arg_bucket         text,
  arg_limit          integer,
  arg_window_seconds integer,
  arg_at             timestamp with time zone
)
  RETURNS TABLE (
    allowed             boolean,
    retry_after_seconds integer
  )
  LANGUAGE plpgsql
  SET search_path TO 'private', 'pg_temp'
  AS $function$
declare
  let_window_start timestamptz;
  let_window_end timestamptz;
  let_hits integer;
begin
  if arg_bucket is null or char_length(arg_bucket) not between 1 and 200 then
    raise exception 'invalid_bucket' using errcode = '22023';
  end if;
  if arg_limit is null or arg_limit < 1 then
    raise exception 'invalid_limit' using errcode = '22023';
  end if;
  -- At most an hour, so the daily prune never deletes a live window.
  if arg_window_seconds is null or arg_window_seconds not between 1 and 3600 then
    raise exception 'invalid_window' using errcode = '22023';
  end if;
  if arg_at is null then
    raise exception 'invalid_time' using errcode = '22023';
  end if;

  let_window_start := to_timestamp(
    floor(extract(epoch from arg_at) / arg_window_seconds) * arg_window_seconds
  );
  let_window_end := let_window_start + make_interval(secs => arg_window_seconds);

  insert into private.rate_limit_windows as w (bucket, window_start, hits)
  values (arg_bucket, let_window_start, 1)
  on conflict (bucket, window_start)
    do update set hits = w.hits + 1
  returning w.hits into let_hits;

  if let_hits <= arg_limit then
    return query select true, 0;
  else
    return query select
      false,
      greatest(1, ceil(extract(epoch from (let_window_end - arg_at)))::integer);
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hit_rate_limit (
  arg_bucket         text,
  arg_limit          integer,
  arg_window_seconds integer
)
  RETURNS TABLE (
    allowed             boolean,
    retry_after_seconds integer
  )
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
  select r.allowed, r.retry_after_seconds
  from private.hit_rate_limit_at(arg_bucket, arg_limit, arg_window_seconds, now()) as r;
$function$;

CREATE INDEX rate_limit_windows_window_start_idx ON private.rate_limit_windows USING btree (window_start);

COMMENT ON FUNCTION "private"."hit_rate_limit_at"(text, integer, integer, timestamp with time zone) IS 'Counts one hit for a bucket in the fixed window containing arg_at. Returns allowed and retry_after_seconds.';

COMMENT ON FUNCTION "public"."hit_rate_limit"(text, integer, integer) IS 'Counts one request against a fixed-window rate limit. Returns allowed and retry_after_seconds.';

COMMENT ON TABLE "private"."rate_limit_windows" IS 'Fixed-window request counters for rate limits. Written only through public.hit_rate_limit.';

REVOKE ALL ON FUNCTION "private"."hit_rate_limit_at"(text, integer, integer, timestamp WITH time zone) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."hit_rate_limit_at"(text, integer, integer, timestamp WITH time zone) TO "postgres";

REVOKE ALL ON FUNCTION "public"."hit_rate_limit"(text, integer, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."hit_rate_limit"(text, integer, integer) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "private"."rate_limit_windows" TO "postgres";

SELECT
  cron.schedule_in_database('prune-rate-limit-windows', '17 * * * *', 'delete from private.rate_limit_windows where window_start < now() - interval ''1 day''', 'postgres', NULL,
  true);
