-- rate_limit_windows: one counter per caller per fixed time window.
--
-- Think of each row as a tally sheet: "this caller, in this window, has made
-- this many requests." There is no IP or agent column because the caller is
-- part of the bucket name, so every caller has its own rows and never shares
-- a count with anyone else.
--
-- bucket is '<limit name>:<subject>', built by hitRateLimit in
-- lib/rate-limit.ts:
--
--   invoke:var_agnt_abc123          an agent calling POST /v1/invoke
--   mcp:var_agnt_abc123             the same agent on the MCP server
--   deviceCode:ip:9f2c...e1         one IP starting varis login
--
-- An IP is stored as an HMAC (64 hex characters) computed by the server, so
-- this table never holds an address.
--
-- window_start is the start of the window the request fell in: time rounded
-- down to the window's length. With a 60-second window, 120 a minute:
--
--   12:00:05  first request   insert  (invoke:var_agnt_abc, 12:00:00, 1)
--   12:00:40  120th request   update  hits = 120               allowed
--   12:00:41  121st request   update  hits = 121               refused, retry in 19 s
--   12:01:02  next request    insert  (invoke:var_agnt_abc, 12:01:00, 1)
--
-- Rows from past windows are never read again; they wait for the prune.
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
