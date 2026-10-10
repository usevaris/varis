SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."hit_rate_limit"(text, integer, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."hit_rate_limit"(text, integer, integer) FROM "authenticated";
