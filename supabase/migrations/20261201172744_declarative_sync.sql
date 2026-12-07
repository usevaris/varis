SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."approve_skill_link"(bigint, uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."approve_skill_link"(bigint, uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."claim_github_delivery"(text, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."claim_github_delivery"(text, integer) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."decline_skill_link"(bigint, uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."decline_skill_link"(bigint, uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."deprecate_missing_skills"(text, uuid, bigint, text[]) FROM "anon";

REVOKE ALL ON FUNCTION "public"."deprecate_missing_skills"(text, uuid, bigint, text[]) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."disconnect_skill_repository"(text, uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."disconnect_skill_repository"(text, uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."new_skill_id"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."new_skill_id"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."publish_skill"(text, uuid, text, text, text, text, jsonb, jsonb, jsonb) FROM "anon";

REVOKE ALL ON FUNCTION "public"."publish_skill"(text, uuid, text, text, text, text, jsonb, jsonb, jsonb) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."request_skill_link"(text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."request_skill_link"(text, text, text) FROM "authenticated";
