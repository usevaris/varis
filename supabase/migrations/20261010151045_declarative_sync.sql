SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."publish_service"(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."publish_service"(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."search_services"(text, text[], integer, integer, real, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."search_services"(text, text[], integer, integer, real, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."update_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."update_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text) FROM "authenticated";
