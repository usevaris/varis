-- Scheduled jobs. pg_cron stores each in cron.job, and the pg-delta engine
-- manages them like any other schema object: declared here, written into
-- migrations as cron.schedule and cron.unschedule calls. A job that runs in
-- the database but is missing here reads as "delete it", and sync refuses to
-- plan.
--
-- The form is the one pg-delta's own export writes: schedule_in_database
-- with the database, the role that runs the job, and whether it is active.

-- Fails calls that can no longer finish (abandoned, silent, or past their
-- deadline) and releases their holds. Every minute, so a silent job fails
-- close to its 300 seconds. See public.expire_stale_invocations.
select cron.schedule_in_database(
  'expire-stale-invocations',
  '* * * * *',
  'select public.expire_stale_invocations()',
  'postgres',
  null,
  true
);

-- Deletes expired invocation outputs and notification tokens, and releases 
-- idempotency keys 48 hours after their call ended. See public.prune_invocation_data.
select cron.schedule_in_database(
  'prune-invocation-data',
  '23 * * * *',
  'select public.prune_invocation_data()',
  'postgres',
  null,
  true
);

-- Deletes rate-limit windows older than a day. Windows last at most an hour,
-- so nothing live is touched. See private.rate_limit_windows.
select cron.schedule_in_database(
  'prune-rate-limit-windows',
  '17 * * * *',
  'delete from private.rate_limit_windows where window_start < now() - interval ''1 day''',
  'postgres',
  null,
  true
);
