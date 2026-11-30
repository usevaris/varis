SET local check_function_bodies = off;

SELECT cron.unschedule('send-emails');

REVOKE ALL ON FUNCTION "public"."archive_queued_email"(bigint) FROM "anon";

REVOKE ALL ON FUNCTION "public"."archive_queued_email"(bigint) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."delete_queued_email"(bigint) FROM "anon";

REVOKE ALL ON FUNCTION "public"."delete_queued_email"(bigint) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."enqueue_email"(jsonb) FROM "anon";

REVOKE ALL ON FUNCTION "public"."enqueue_email"(jsonb) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."read_queued_emails"(integer, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."read_queued_emails"(integer, integer) FROM "authenticated";

CREATE OR REPLACE FUNCTION private.has_emails_to_send()
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pgmq', 'pg_temp'
  AS $function$
begin
  return exists (select 1 from pgmq.q_emails where vt <= clock_timestamp());
end;
$function$;

COMMENT ON FUNCTION "private"."has_emails_to_send"() IS 'True when the email queue holds an email ready to send, so the send-emails cron calls the route only then.';

REVOKE ALL ON FUNCTION "private"."has_emails_to_send"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."has_emails_to_send"() TO "postgres";

SELECT cron.schedule_in_database('send-emails', '* * * * *', 'select private.call_job(''send-emails'') where private.has_emails_to_send()', 'postgres', NULL, true);
