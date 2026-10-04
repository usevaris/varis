select cron.schedule(
  'expire-stale-invocations',
  '*/5 * * * *',
  'select public.expire_stale_invocations()'
);
