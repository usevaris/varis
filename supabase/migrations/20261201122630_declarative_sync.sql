SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."claim_github_delivery"(text, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."claim_github_delivery"(text, integer) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."connect_github_installation"(bigint, text, uuid, bigint, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."connect_github_installation"(bigint, text, uuid, bigint, text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."due_github_deliveries"(integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."due_github_deliveries"(integer) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."finish_github_delivery"(text, text, text, uuid, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."finish_github_delivery"(text, text, text, uuid, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."record_github_delivery"(text, bigint, bigint, text, text, text, bigint, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."record_github_delivery"(text, bigint, bigint, text, text, text, bigint, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."record_github_delivery_error"(text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."record_github_delivery_error"(text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."record_github_installation_event"(bigint, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."record_github_installation_event"(bigint, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."rerun_github_delivery"(bigint, bigint) FROM "anon";

REVOKE ALL ON FUNCTION "public"."rerun_github_delivery"(bigint, bigint) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."set_github_delivery_check_run"(text, bigint) FROM "anon";

REVOKE ALL ON FUNCTION "public"."set_github_delivery_check_run"(text, bigint) FROM "authenticated";
