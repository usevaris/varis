ALTER TABLE "public"."invocations"
  DROP CONSTRAINT "invocations_failure_reason_check";

ALTER TABLE "public"."invocations"
  ADD CONSTRAINT "invocations_failure_reason_check"
    CHECK
    (((failure_reason IS NULL) OR (failure_reason = ANY (ARRAY['provider_error'::text, 'timeout'::text, 'schema_violation'::text, 'gateway_error'::text,
    'provider_stopped_reporting'::text, 'deadline_exceeded'::text, 'output_too_large'::text]))));
