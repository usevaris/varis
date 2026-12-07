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

-- HTTP jobs. Each asks its Next.js route to run through private.call_job,
-- which does nothing until the jobs_base_url and cron_secret Vault secrets
-- are set. These replaced the Vercel crons in vercel.json, which the Hobby
-- plan limits to once a day.

-- Checks Stripe's balance against the ledger, and emails an alert when money
-- doesn't add up. Daily at 06:00 UTC. See app/api/jobs/reconcile-topups.
select cron.schedule_in_database(
  'reconcile-topups',
  '0 6 * * *',
  'select private.call_job(''reconcile-topups'')',
  'postgres',
  null,
  true
);

-- Pays providers their month's earnings, on PAYOUT_RUN_SCHEDULE in
-- lib/payments/payout-rules.ts, which payout-rules.test.ts checks against
-- this line. See app/api/jobs/provider-transfers.
select cron.schedule_in_database(
  'provider-transfers',
  '0 6 1 * *',
  'select private.call_job(''provider-transfers'')',
  'postgres',
  null,
  true
);

-- Deletes pg_cron's own run history older than a week. pg_cron never cleans
-- cron.job_run_details, and with jobs every minute it grows by thousands of
-- rows a day.
select cron.schedule_in_database(
  'prune-cron-history',
  '41 3 * * *',
  'delete from cron.job_run_details where end_time < now() - interval ''7 days''',
  'postgres',
  null,
  true
);

-- Sends one batch from the email queue: the retry behind lib/email/queue.ts.
-- Checks every minute, but calls the route only when an email is ready to
-- send (private.has_emails_to_send), so an empty queue costs a query, not a
-- Vercel function. See app/api/jobs/send-emails.
select cron.schedule_in_database(
  'send-emails',
  '* * * * *',
  'select private.call_job(''send-emails'') where private.has_emails_to_send()',
  'postgres',
  null,
  true
);

-- Processes pushes from the GitHub publishing app that the webhook's own run
-- didn't finish: the retry GitHub never does. Checks every minute, but calls
-- the route only when a delivery is due (private.has_github_deliveries_due).
-- See app/api/jobs/retry-github-deliveries.
select cron.schedule_in_database(
  'retry-github-deliveries',
  '* * * * *',
  'select private.call_job(''retry-github-deliveries'') where private.has_github_deliveries_due()',
  'postgres',
  null,
  true
);

-- Deletes the staged files of dashboard skill uploads abandoned more than a
-- day ago. Hourly, and only when there's something to delete, so an empty
-- staging area costs a query, not a Vercel function. See
-- app/api/jobs/prune-skill-uploads and public.stale_skill_uploads.
select cron.schedule_in_database(
  'prune-skill-uploads',
  '41 * * * *',
  'select private.call_job(''prune-skill-uploads'') where exists (select 1 from public.stale_skill_uploads(1))',
  'postgres',
  null,
  true
);
