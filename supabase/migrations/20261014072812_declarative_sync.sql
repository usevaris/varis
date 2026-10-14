SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."approve_oauth_grant"(uuid, text, text, text, text, text, text, integer, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."approve_oauth_grant"(uuid, text, text, text, text, text, text, integer, integer) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."exchange_oauth_code"(text, text, text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."exchange_oauth_code"(text, text, text, text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."rotate_oauth_refresh_token"(text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."rotate_oauth_refresh_token"(text, text, text) FROM "authenticated";
