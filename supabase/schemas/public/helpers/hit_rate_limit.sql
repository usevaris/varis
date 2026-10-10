-- hit_rate_limit: counts one request against a rate limit, now.
--
--   select * from public.hit_rate_limit('invoke:agent:var_agnt_x', 120, 60);
--
-- Every rate limit in the app goes through this one function, through
-- lib/rate-limit.ts. The bucket names who is counted and where; the limit and
-- window come from the caller, so changing a limit is a code change, not a
-- migration. See private.hit_rate_limit_at for how windows are counted.
--
-- Security definer because it writes to private. Granted to service_role
-- only: callers are server routes, and none of them trusts the browser.
create function public.hit_rate_limit(
  arg_bucket text,
  arg_limit integer,
  arg_window_seconds integer
)
returns table (allowed boolean, retry_after_seconds integer)
language sql
volatile
security definer
set search_path = public, private, pg_temp
as $$
  select r.allowed, r.retry_after_seconds
  from private.hit_rate_limit_at(arg_bucket, arg_limit, arg_window_seconds, now()) as r;
$$;

comment on function public.hit_rate_limit(text, integer, integer) is
  'Counts one request against a fixed-window rate limit. Returns allowed and retry_after_seconds.';
