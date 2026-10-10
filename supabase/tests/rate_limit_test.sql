-- supabase/tests/rate_limit_test.sql
--
-- hit_rate_limit and private.hit_rate_limit_at: counting to the limit,
-- refusing past it with the seconds left, rolling over to a fresh window,
-- keeping buckets apart, rejecting bad arguments, and staying out of reach
-- of browsers.
--
-- now() is fixed for the whole transaction, so the window tests call
-- hit_rate_limit_at with explicit times. Windows are aligned to the Unix
-- epoch: with a 60-second window, 12:00:00 to 12:00:59 is one window.

begin;
select plan(17);

-- Counting to the limit ---------------------------------------------------------

-- One call per statement: a lateral call that doesn't reference its outer row
-- runs once, not once per row.
select is(
  (select r.allowed from private.hit_rate_limit_at('test:a', 3, 60, '2026-10-10 12:00:05+00') as r),
  true,
  'the first hit is allowed'
);

select is(
  (select r.allowed from private.hit_rate_limit_at('test:a', 3, 60, '2026-10-10 12:00:05+00') as r),
  true,
  'the second hit is allowed'
);

select is(
  (select r.allowed from private.hit_rate_limit_at('test:a', 3, 60, '2026-10-10 12:00:05+00') as r),
  true,
  'the hit at the limit is allowed'
);

select is(
  (select row(r.allowed, r.retry_after_seconds)::text
   from private.hit_rate_limit_at('test:a', 3, 60, '2026-10-10 12:00:05+00') as r),
  row(false, 55)::text,
  'the hit past the limit is refused, with the seconds until the window ends'
);

select is(
  (select r.retry_after_seconds
   from private.hit_rate_limit_at('test:a', 3, 60, '2026-10-10 12:00:59.5+00') as r),
  1,
  'retry_after rounds up and is at least 1'
);

select is(
  (select hits from private.rate_limit_windows
   where bucket = 'test:a' and window_start = '2026-10-10 12:00:00+00'),
  5,
  'every hit in the window is counted in one row'
);

-- Rolling over ------------------------------------------------------------------

select is(
  (select row(r.allowed, r.retry_after_seconds)::text
   from private.hit_rate_limit_at('test:a', 3, 60, '2026-10-10 12:01:00+00') as r),
  row(true, 0)::text,
  'the first hit in the next window is allowed again'
);

select is(
  (select hits from private.rate_limit_windows
   where bucket = 'test:a' and window_start = '2026-10-10 12:01:00+00'),
  1,
  'the next window counts from one'
);

select is(
  (select r.allowed
   from private.hit_rate_limit_at('test:b', 1, 600, '2026-10-10 12:09:59+00') as r),
  true,
  'a 10-minute window starts on the epoch-aligned boundary'
);

select is(
  (select r.allowed
   from private.hit_rate_limit_at('test:b', 1, 600, '2026-10-10 12:10:00+00') as r),
  true,
  'and rolls over on the next one'
);

-- Buckets -----------------------------------------------------------------------

select is(
  (select r.allowed
   from private.hit_rate_limit_at('test:c', 3, 60, '2026-10-10 12:00:05+00') as r),
  true,
  'another bucket in the same window has its own count'
);

-- The public function -----------------------------------------------------------

select is(
  (select row(r.allowed, r.retry_after_seconds)::text
   from public.hit_rate_limit('test:now', 1, 60) as r),
  row(true, 0)::text,
  'hit_rate_limit counts at now() and allows the first hit'
);

select is(
  (select r.allowed from public.hit_rate_limit('test:now', 1, 60) as r),
  false,
  'and refuses the second against a limit of 1'
);

-- Bad arguments -----------------------------------------------------------------

select throws_ok(
  $$ select * from public.hit_rate_limit('', 1, 60) $$,
  '22023', 'invalid_bucket',
  'an empty bucket is rejected'
);

select throws_ok(
  $$ select * from public.hit_rate_limit('test:x', 0, 60) $$,
  '22023', 'invalid_limit',
  'a limit below 1 is rejected'
);

select throws_ok(
  $$ select * from public.hit_rate_limit('test:x', 1, 3601) $$,
  '22023', 'invalid_window',
  'a window over an hour is rejected, so the daily prune never removes a live one'
);

-- Access ------------------------------------------------------------------------

select ok(
  not has_function_privilege('anon', 'public.hit_rate_limit(text, integer, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.hit_rate_limit(text, integer, integer)', 'execute')
  and has_function_privilege('service_role', 'public.hit_rate_limit(text, integer, integer)', 'execute'),
  'only service_role may call hit_rate_limit'
);

select * from finish();
rollback;
