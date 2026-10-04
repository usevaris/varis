-- Schemas and extensions. Runs before every table.

-- Money functions live here so they are never exposed as PostgREST RPC
-- endpoints. The gateway reaches them with the secret key. The browser cannot
-- reach them at all.
create schema if not exists private;

-- pgTAP backs the tests in supabase/tests/.
create extension if not exists pgtap with schema extensions;

-- pg_cron runs public.expire_stale_invocations every five minutes. The schedule
-- itself is a row in cron.job, which the declarative diff does not capture,
-- so it lives in a hand-written migration, not here.
create extension if not exists pg_cron;
