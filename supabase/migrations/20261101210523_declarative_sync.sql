SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."admin_invocations_by_day"(uuid, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_invocations_by_day"(uuid, integer) FROM "authenticated";
