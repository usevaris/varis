-- hit_rate_limit_at: counts one hit for a bucket at a given time, and says
-- whether it is within the limit.
--
-- Fixed windows: time is cut into arg_window_seconds slices aligned to the
-- Unix epoch, and each slice counts from zero. The insert and the increment
-- are one statement, so concurrent hits never overshoot the limit.
--
-- Returns allowed, and retry_after_seconds: 0 when allowed, otherwise the
-- whole seconds until the window rolls over, at least 1.
--
-- Takes the time as an argument so tests can step across a window boundary.
-- public.hit_rate_limit is the only caller, and always passes now().
create function private.hit_rate_limit_at(
  arg_bucket text,
  arg_limit integer,
  arg_window_seconds integer,
  arg_at timestamptz
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
volatile
set search_path = private, pg_temp
as $$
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
$$;

comment on function private.hit_rate_limit_at(text, integer, integer, timestamptz) is
  'Counts one hit for a bucket in the fixed window containing arg_at. Returns allowed and retry_after_seconds.';
