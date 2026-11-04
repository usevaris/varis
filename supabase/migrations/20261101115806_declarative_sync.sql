SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."admin_invocations_by_day"(uuid, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_invocations_by_day"(uuid, integer) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."begin_invocation"(text, text, text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."begin_invocation"(text, text, text, text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."find_invocation_by_key"(text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."find_invocation_by_key"(text, text) FROM "authenticated";
