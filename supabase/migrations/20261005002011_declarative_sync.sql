SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."credit_topup"(text, integer, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."credit_topup"(text, integer, text) FROM "authenticated";
