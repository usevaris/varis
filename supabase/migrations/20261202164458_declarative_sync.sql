SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."review_skill"(text, text, integer, integer, integer, bigint, bigint, text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."review_skill"(text, text, integer, integer, integer, bigint, bigint, text, text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."search_skills"(text, text, integer, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."search_skills"(text, text, integer, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."submit_report"(text, text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."submit_report"(text, text, text, text) FROM "authenticated";
