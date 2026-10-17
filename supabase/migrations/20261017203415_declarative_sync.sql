SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."fail_payout"(text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."fail_payout"(text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."record_payout"(text, date, timestamp WITH time zone, bigint) FROM "anon";

REVOKE ALL ON FUNCTION "public"."record_payout"(text, date, timestamp WITH time zone, bigint) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."set_payout_account_country"(text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."set_payout_account_country"(text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."settle_payout"(text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."settle_payout"(text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."transferable_earnings"(timestamp WITH time zone) FROM "anon";

REVOKE ALL ON FUNCTION "public"."transferable_earnings"(timestamp WITH time zone) FROM "authenticated";
