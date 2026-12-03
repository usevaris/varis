SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."skill_price_change_recipients"(text, integer, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."skill_price_change_recipients"(text, integer, integer) FROM "authenticated";
