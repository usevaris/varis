SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."exchange_device_code"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."exchange_device_code"(text) FROM "authenticated";
