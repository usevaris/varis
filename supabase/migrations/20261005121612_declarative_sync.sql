SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."owner_payout_account"(text, uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."owner_payout_account"(text, uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."set_owner_stripe_account_id"(text, uuid, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."set_owner_stripe_account_id"(text, uuid, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."set_payouts_status"(text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."set_payouts_status"(text, text) FROM "authenticated";
