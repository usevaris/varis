SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."accept_invocation"(text, timestamp WITH time zone, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."accept_invocation"(text, timestamp WITH time zone, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."authenticate_invocation_notification"(text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."authenticate_invocation_notification"(text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."expire_stale_invocations"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."expire_stale_invocations"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."issue_invocation_notification_token"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."issue_invocation_notification_token"(text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."record_invocation_progress"(text, smallint, timestamp WITH time zone, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."record_invocation_progress"(text, smallint, timestamp WITH time zone, text) FROM "authenticated";
