SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."record_payout"(text, date, timestamp WITH time zone, bigint, bigint, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."record_payout"(text, date, timestamp WITH time zone, bigint, bigint, integer) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."search_services"(text, text[], integer, integer, real, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."search_services"(text, text[], integer, integer, real, text, text) FROM "authenticated";
