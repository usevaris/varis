SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."admin_overview"(uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_overview"(uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."grant_first_invocation_credits"(text, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."grant_first_invocation_credits"(text, integer) FROM "authenticated";
