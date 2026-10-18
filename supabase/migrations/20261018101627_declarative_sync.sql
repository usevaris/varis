SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."owner_payout_account"(text, uuid, timestamp WITH time zone) FROM "anon";

REVOKE ALL ON FUNCTION "public"."owner_payout_account"(text, uuid, timestamp WITH time zone) FROM "authenticated";
