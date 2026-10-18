SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."reverse_payout"(text, integer, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."reverse_payout"(text, integer, text) FROM "authenticated";
