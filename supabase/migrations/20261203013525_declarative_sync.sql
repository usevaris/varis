SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."record_github_scan"(bigint, bigint, text, text, text, bigint, text, uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."record_github_scan"(bigint, bigint, text, text, text, bigint, text, uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."stale_skill_uploads"(integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."stale_skill_uploads"(integer) FROM "authenticated";
