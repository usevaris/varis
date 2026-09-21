SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."grant_signup_credits"(text, uuid, integer) FROM "anon";

REVOKE ALL ON FUNCTION "public"."grant_signup_credits"(text, uuid, integer) FROM "authenticated";

ALTER TABLE "public"."agent_credentials"
  ADD CONSTRAINT "agent_credentials_expiry_shape" CHECK (((credential_type = 'oauth'::text) OR (expires_at IS NULL)));

ALTER TABLE "public"."transactions"
  ALTER COLUMN "id" SET DEFAULT private.generate_id('trxn'::text);
