SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."begin_invocation"(text, text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."begin_invocation"(text, text, text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."complete_invocation"(text, text, text, integer, timestamp WITH time zone, timestamp WITH time zone) FROM "anon";

REVOKE ALL ON FUNCTION "public"."complete_invocation"(text, text, text, integer, timestamp WITH time zone, timestamp WITH time zone) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."expire_stale_invocations"(interval) FROM "anon";

REVOKE ALL ON FUNCTION "public"."expire_stale_invocations"(interval) FROM "authenticated";

DROP POLICY "invocations_select_consumer" ON "public"."invocations";

DROP INDEX "public"."invocations_owner_created_at_idx";

ALTER TABLE "public"."invocations"
  DROP CONSTRAINT "invocations_owner_id_fkey";

ALTER TABLE "public"."invocations"
  DROP COLUMN "owner_id";

ALTER TABLE "public"."invocations"
  ADD COLUMN "agent_owner_id" text NOT NULL;

ALTER TABLE "public"."invocations"
  ADD CONSTRAINT "invocations_agent_owner_id_fkey" FOREIGN KEY (agent_owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;

CREATE INDEX invocations_owner_created_at_idx ON public.invocations USING btree (agent_owner_id, created_at DESC);

CREATE POLICY "invocations_select_consumer" ON "public"."invocations"
  FOR SELECT
  TO "authenticated"
  USING (public.is_member(agent_owner_id));
