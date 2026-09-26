SET local check_function_bodies = off;

ALTER TABLE "public"."developer_keys"
  DROP CONSTRAINT "developer_keys_created_by_user_id_fkey";

ALTER TABLE "public"."developer_keys"
  DROP CONSTRAINT "developer_keys_owner_id_fkey";

ALTER TABLE "public"."developer_keys"
  DROP CONSTRAINT "developer_keys_revoked_by_user_id_fkey";

DROP FUNCTION "public"."create_developer_key"(text, text, uuid);

DROP FUNCTION "public"."revoke_developer_key"(text, uuid);

DROP TABLE "public"."developer_keys";
