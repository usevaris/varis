SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."suggest_owner_slug"(uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."suggest_owner_slug"(uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."user_id_for_github_account"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."user_id_for_github_account"(text) FROM "authenticated";
