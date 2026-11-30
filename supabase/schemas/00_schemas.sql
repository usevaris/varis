-- Schemas and extensions. Runs before every table.

-- Money functions live here so they are never exposed as PostgREST RPC
-- endpoints. The gateway reaches them with the secret key. The browser cannot
-- reach them at all.
create schema if not exists private;

-- pgTAP backs the tests in supabase/tests/.
create extension if not exists pgtap with schema extensions;

-- Preinstalled by Supabase, declared so the pg-delta engine knows the schema
-- depends on them: pgcrypto for digest() and gen_random_bytes() in the
-- secret and hashing helpers, uuid-ossp for UUID defaults.
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;

-- pg_cron runs the jobs declared in public/configs/002_cron_jobs.sql.
create extension if not exists pg_cron;

-- pg_net makes the HTTP calls those jobs need: private.call_job asks a
-- Next.js job route to run. Asynchronous: a request goes out after its
-- transaction commits, and its response lands in net._http_response.
create extension if not exists pg_net with schema extensions;

-- pgmq holds the email queue, declared in public/configs/003_queues.sql.
-- Reached only through the wrappers in public/helpers/email_queue.sql; the
-- pgmq_public API stays off.
create extension if not exists pgmq;
