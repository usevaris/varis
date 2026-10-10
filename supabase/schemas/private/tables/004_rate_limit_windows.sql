-- rate_limit_windows: one counter per caller per fixed time window.
--
-- A bucket names who is counted and on which endpoint, for example
-- 'invoke:agent:var_agnt_...' or 'device_code:ip:<hmac>'. IPs arrive as an
-- HMAC computed by the server (lib/rate-limit.ts), so this table never holds
-- an address. window_start is the start of the fixed window the hit fell in.
--
-- In private: only public.hit_rate_limit writes here, through
-- private.hit_rate_limit_at. A cron job deletes windows older than a day,
-- so the table holds about one day of counters.
create table private.rate_limit_windows (
  bucket text not null
    constraint rate_limit_windows_bucket_length
      check (char_length(bucket) between 1 and 200),
  window_start timestamptz not null,
  hits integer not null default 1
    constraint rate_limit_windows_hits_positive check (hits > 0),
  primary key (bucket, window_start)
);

-- The daily prune deletes by age.
create index rate_limit_windows_window_start_idx
  on private.rate_limit_windows (window_start);

alter table private.rate_limit_windows enable row level security;

comment on table private.rate_limit_windows is
  'Fixed-window request counters for rate limits. Written only through public.hit_rate_limit.';
