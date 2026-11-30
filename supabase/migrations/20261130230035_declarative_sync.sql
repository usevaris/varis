SET local check_function_bodies = off;

CREATE EXTENSION "pg_net" SCHEMA "extensions";

CREATE EXTENSION "pgmq";

CREATE OR REPLACE FUNCTION private.call_job (
  arg_job text
)
  RETURNS bigint
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'extensions', 'pg_temp'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.archive_queued_email (
  arg_msg_id bigint
)
  RETURNS boolean
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO 'public', 'pgmq', 'pg_temp'
  AS $function$
  select pgmq.archive('emails', arg_msg_id);
$function$;

CREATE OR REPLACE FUNCTION public.delete_queued_email (
  arg_msg_id bigint
)
  RETURNS boolean
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO 'public', 'pgmq', 'pg_temp'
  AS $function$
  select pgmq.delete('emails', arg_msg_id);
$function$;

CREATE OR REPLACE FUNCTION public.enqueue_email (
  arg_message jsonb
)
  RETURNS bigint
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pgmq', 'pg_temp'
  AS $function$
begin
  -- The fields every send needs. Anything else the sender passes through.
  if arg_message is null
    or jsonb_typeof(arg_message) <> 'object'
    or coalesce(arg_message ->> 'from', '') = ''
    or coalesce(arg_message ->> 'to', '') = ''
    or coalesce(arg_message ->> 'subject', '') = ''
    or coalesce(arg_message ->> 'html', '') = ''
    or coalesce(arg_message ->> 'text', '') = ''
  then
    raise exception 'invalid_email'
      using errcode = '22023',
            detail = 'An email needs from, to, subject, html, and text.';
  end if;

  return (select pgmq.send('emails', arg_message));
end;
$function$;

CREATE OR REPLACE FUNCTION public.read_queued_emails (
  arg_visibility_seconds integer,
  arg_limit              integer
)
  RETURNS TABLE (
    msg_id  bigint,
    read_ct integer,
    message jsonb
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pgmq', 'pg_temp'
  AS $function$
begin
  if arg_visibility_seconds is null or arg_visibility_seconds < 1
    or arg_limit is null or arg_limit not between 1 and 100
  then
    raise exception 'invalid_queue_read' using errcode = '22023';
  end if;

  return query
  select r.msg_id, r.read_ct, r.message
  from pgmq.read('emails', arg_visibility_seconds, arg_limit) as r;
end;
$function$;

COMMENT ON EXTENSION "pg_net" IS 'Async HTTP';

COMMENT ON EXTENSION "pgmq" IS 'A lightweight message queue. Like AWS SQS and RSMQ but on Postgres.';

COMMENT ON FUNCTION "private"."call_job"(text) IS 'GETs <jobs_base_url>/<job> with the cron secret, from pg_cron. Null when the Vault secrets are unset.';

COMMENT ON FUNCTION "public"."archive_queued_email"(bigint) IS 'Moves an email that ran out of tries to the archive, for a human to look at.';

COMMENT ON FUNCTION "public"."delete_queued_email"(bigint) IS 'Removes a sent email from the queue.';

COMMENT ON FUNCTION "public"."enqueue_email"(jsonb) IS 'Queues one rendered email (from, to, subject, html, text). Returns its message ID.';

COMMENT ON FUNCTION "public"."read_queued_emails"(integer, integer) IS 'Takes up to arg_limit queued emails, hidden from other readers for arg_visibility_seconds.';

REVOKE ALL ON FUNCTION "private"."call_job"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."call_job"(text) TO "postgres";

REVOKE ALL ON FUNCTION "public"."archive_queued_email"(bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."archive_queued_email"(bigint) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."delete_queued_email"(bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."delete_queued_email"(bigint) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."enqueue_email"(jsonb) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."enqueue_email"(jsonb) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."read_queued_emails"(integer, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."read_queued_emails"(integer, integer) TO "postgres", "service_role";

SELECT cron.schedule_in_database('provider-transfers', '0 6 1 * *', 'select private.call_job(''provider-transfers'')', 'postgres', NULL, true);

SELECT cron.schedule_in_database('prune-cron-history', '41 3 * * *', 'delete from cron.job_run_details where end_time < now() - interval ''7 days''', 'postgres', NULL, true);

SELECT cron.schedule_in_database('reconcile-topups', '0 6 * * *', 'select private.call_job(''reconcile-topups'')', 'postgres', NULL, true);

SELECT cron.schedule_in_database('send-emails', '* * * * *', 'select private.call_job(''send-emails'')', 'postgres', NULL, true);
