SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."submit_skill_intake"(text, text, text, text, text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."submit_skill_intake"(text, text, text, text, text, text, text) FROM "authenticated";
