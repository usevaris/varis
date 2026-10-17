SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."held_payouts"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."held_payouts"() FROM "authenticated";
