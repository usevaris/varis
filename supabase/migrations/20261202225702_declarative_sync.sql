SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."deprecate_skill"(text, uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."deprecate_skill"(text, uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."skill_reviews_for_creator"(text, uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."skill_reviews_for_creator"(text, uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."skill_version_usage"(text, uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."skill_version_usage"(text, uuid) FROM "authenticated";
