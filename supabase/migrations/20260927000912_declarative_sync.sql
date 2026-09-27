SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."join_waitlist"(text, text, text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."join_waitlist"(text, text, text, text, text) FROM "authenticated";
