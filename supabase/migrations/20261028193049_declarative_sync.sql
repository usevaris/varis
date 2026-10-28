SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."admin_grant_coupons"(uuid, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_grant_coupons"(uuid, integer) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."admin_mint_grant_coupon"(uuid, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."admin_mint_grant_coupon"(uuid, integer) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."redeem_grant_coupon"(text, uuid, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."redeem_grant_coupon"(text, uuid, text) FROM "authenticated";
