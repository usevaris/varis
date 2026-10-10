SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."handle_user_updated"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."handle_user_updated"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."is_agent_member"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."is_member"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."is_member"(text, uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."is_member"(text, uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."sync_agent_category_scope"() FROM "anon";

REVOKE ALL ON FUNCTION "public"."sync_agent_category_scope"() FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM PUBLIC;

REVOKE ALL ON FUNCTION "public"."handle_user_updated"() FROM PUBLIC;

REVOKE ALL ON FUNCTION "public"."is_agent_member"(text) FROM PUBLIC;

REVOKE ALL ON FUNCTION "public"."is_member"(text) FROM PUBLIC;

REVOKE ALL ON FUNCTION "public"."is_member"(text, uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION "public"."sync_agent_category_scope"() FROM PUBLIC;
