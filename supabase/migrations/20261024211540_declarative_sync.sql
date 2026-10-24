SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."admin_platform_position"(uuid, bigint) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_platform_position"(uuid, bigint) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."platform_position"(bigint) FROM "anon";

REVOKE ALL ON FUNCTION "public"."platform_position"(bigint) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."record_platform_payout"(text, text, bigint, timestamp WITH time zone) FROM "anon";

REVOKE ALL ON FUNCTION "public"."record_platform_payout"(text, text, bigint, timestamp WITH time zone) FROM "authenticated";
