SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."record_skill_check_in"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."record_skill_check_in"(text) FROM "authenticated";
