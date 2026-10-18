SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."set_payouts_status"(text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."set_payouts_status"(text, text, text) FROM "authenticated";
