SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."create_agent"(text, text, uuid, integer, integer, text[]) FROM "anon";

REVOKE ALL ON FUNCTION "public"."create_agent"(text, text, uuid, integer, integer, text[]) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."create_developer_key"(text, text, uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."create_developer_key"(text, text, uuid) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."publish_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."publish_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."revoke_developer_key"(text, uuid) FROM "anon";

REVOKE ALL ON FUNCTION "public"."revoke_developer_key"(text, uuid) FROM "authenticated";

REVOKE ALL ("created_at") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("created_at") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("created_by_user_id") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("created_by_user_id") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("display_prefix") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("display_prefix") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("last_used_at") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("last_used_at") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("name") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("name") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("owner_id") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("owner_id") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("revoked_at") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("revoked_at") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("revoked_by_user_id") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("revoked_by_user_id") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("scopes") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("scopes") ON TABLE "public"."developer_keys" TO "authenticated";
