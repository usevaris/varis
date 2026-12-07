-- call_job: asks a Next.js job route to run, from a pg_cron schedule.
--
-- The schedules live here, in the database (public/configs/002_cron_jobs.sql),
-- and the work stays in Next.js (app/api/jobs/<job>/route.ts). This is the
-- bridge: one HTTP GET to <jobs base URL>/<job> with CRON_SECRET as a bearer
-- token, which is what the routes' isCron check expects.
--
-- Why not Vercel cron: the Hobby plan runs a cron at most once a day. pg_cron
-- runs every minute, so the email drain and the GitHub retry job can retry
-- promptly.
--
-- Two Vault secrets, set by hand once per environment, never in a schema
-- file:
--
--   jobs_base_url  where the job routes answer, without a trailing slash:
--                  https://api.usevaris.com/jobs in production, and
--                  http://host.docker.internal:3000/api/jobs locally, because
--                  the database runs in Docker and reaches the dev server on
--                  the host machine
--   cron_secret    the same value as CRON_SECRET in the app's environment
--
-- With either secret missing, it does nothing and returns null, so a local
-- database without them stays quiet rather than erroring every minute.
--
-- Fire and forget. pg_net sends the request after the scheduling transaction
-- commits and never retries. The routes answer at once and do their work in
-- after(), so the 10-second timeout covers only the answer, not the work. A
-- missed or failed run is picked up by the next one: every job is safe to
-- repeat. Responses stay in net._http_response for 6 hours, which is where
-- to look when a job didn't run.
--
-- Security definer, owned by postgres, so it can read Vault. No role but
-- postgres, which pg_cron runs as, may call it.
create or replace function private.call_job(arg_job text)
returns bigint
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  let_base_url text;
  let_secret text;
begin
  if arg_job is null or arg_job !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'invalid_job_name' using errcode = '22023';
  end if;

  select s.decrypted_secret into let_base_url
  from vault.decrypted_secrets as s
  where s.name = 'jobs_base_url';

  select s.decrypted_secret into let_secret
  from vault.decrypted_secrets as s
  where s.name = 'cron_secret';

  if let_base_url is null or let_secret is null then
    return null;
  end if;

  return net.http_get(
    url := rtrim(let_base_url, '/') || '/' || arg_job,
    headers := jsonb_build_object('Authorization', 'Bearer ' || let_secret),
    timeout_milliseconds := 10000
  );
end;
$$;

comment on function private.call_job(text) is
  'GETs <jobs_base_url>/<job> with the cron secret, from pg_cron. Null when the Vault secrets are unset.';

revoke all on function private.call_job(text) from public;
