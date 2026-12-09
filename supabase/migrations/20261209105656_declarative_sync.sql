SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."transaction_skills"(text[], uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."transaction_skills"(text[], uuid) FROM "authenticated";
