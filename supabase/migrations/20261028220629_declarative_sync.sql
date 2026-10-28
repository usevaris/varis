SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."admin_grant_coupons"(uuid, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_grant_coupons"(uuid, integer) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."admin_mint_grant_coupon"(uuid, integer, timestamp WITH time zone) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_mint_grant_coupon"(uuid, integer, timestamp WITH time zone) FROM "authenticated";
