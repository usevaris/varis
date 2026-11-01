SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."complete_invocation"(text, text, text, integer, timestamp WITH time zone, timestamp WITH time zone) FROM "service_role";

REVOKE ALL ON FUNCTION "public"."fail_invocation_credits"(text) FROM "service_role";

REVOKE ALL ON FUNCTION "public"."settle_invocation"(text) FROM "service_role";

CREATE TABLE "private"."invocation_outputs" (
  "invocation_id" text                     NOT NULL,
  "ciphertext"    text                     NOT NULL,
  "key_version"   smallint                 NOT NULL,
  "read_at"       timestamp with time zone,
  "expires_at"    timestamp with time zone NOT NULL,
  "created_at"    timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "invocation_outputs_key_version_positive" CHECK ((key_version > 0)),
  CONSTRAINT "invocation_outputs_pkey" PRIMARY KEY (invocation_id)
);

ALTER TABLE "private"."invocation_outputs"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."invocations"
  ADD COLUMN "provider_accepted_at" timestamp WITH time zone;

ALTER TABLE "public"."invocations"
  ADD COLUMN "output_stored" boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.finish_invocation (
  arg_invocation_id         text,
  arg_status                text,
  arg_failure_reason        text,
  arg_provider_status_code  integer,
  arg_provider_started_at   timestamp with time zone,
  arg_provider_completed_at timestamp with time zone,
  arg_output_ciphertext     text,
  arg_output_key_version    smallint,
  arg_output_delivered      boolean,
  arg_keep_if_accepted      boolean
)
  RETURNS public.invocations
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_invocation public.invocations;
begin
  if arg_status not in ('success', 'failed') then
    raise exception 'invalid_terminal_status' using errcode = '22023';
  end if;

  select * into let_invocation
  from public.invocations
  where id = arg_invocation_id
  for update;

  if let_invocation.id is null then
    raise exception 'invocation_not_found' using errcode = 'P0002';
  end if;

  if let_invocation.status <> 'processing' then
    return let_invocation;
  end if;

  if arg_keep_if_accepted and let_invocation.provider_accepted_at is not null then
    return let_invocation;
  end if;

  if arg_status = 'success' then
    perform * from public.settle_invocation (arg_invocation_id);
  else
    perform public.fail_invocation_credits (arg_invocation_id);
  end if;

  select * into let_invocation
  from public.complete_invocation (
    arg_invocation_id,
    arg_status,
    arg_failure_reason,
    arg_provider_status_code,
    arg_provider_started_at,
    arg_provider_completed_at
  );

  if arg_status = 'success' and arg_output_ciphertext is not null then
    insert into private.invocation_outputs (
      invocation_id, ciphertext, key_version, read_at, expires_at
    )
    values (
      arg_invocation_id,
      arg_output_ciphertext,
      arg_output_key_version,
      case when arg_output_delivered then now() end,
      now() + case when arg_output_delivered
        then interval '1 hour' else interval '24 hours' end
    );

    update public.invocations
    set output_stored = true
    where id = arg_invocation_id
    returning * into let_invocation;
  end if;

  return let_invocation;
end;
$function$;

CREATE OR REPLACE FUNCTION public.prune_invocation_data()
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_outputs integer;
  let_keys integer;
begin
  delete from private.invocation_outputs
  where invocation_id in (
    select o.invocation_id
    from private.invocation_outputs as o
    where o.expires_at <= now()
    limit 10000
  );
  get diagnostics let_outputs = row_count;

  update public.invocations
  set idempotency_key = null
  where id in (
    select i.id
    from public.invocations as i
    where i.idempotency_key is not null
      and i.completed_at < now() - interval '48 hours'
    limit 10000
  );
  get diagnostics let_keys = row_count;

  return let_outputs + let_keys;
end;
$function$;

CREATE OR REPLACE FUNCTION public.read_invocation_output (
  arg_invocation_id text
)
  RETURNS TABLE (
    ciphertext  text,
    key_version smallint
  )
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO 'private', 'pg_temp'
  AS $function$
  update private.invocation_outputs as o
  set read_at = coalesce (o.read_at, now()),
      expires_at = least (o.expires_at, now() + interval '1 hour')
  where o.invocation_id = arg_invocation_id
    and o.expires_at > now()
  returning o.ciphertext, o.key_version;
$function$;

ALTER TABLE "private"."invocation_outputs"
  ADD CONSTRAINT "invocation_outputs_invocation_id_fkey" FOREIGN KEY (invocation_id) REFERENCES public.invocations(id) ON DELETE CASCADE;

CREATE INDEX invocation_outputs_expires_at_idx ON private.invocation_outputs USING btree (expires_at);

COMMENT ON TABLE "private"."invocation_outputs" IS 'Successful invocation outputs, encrypted in application code, kept 24 hours after the invocation finishes.';

REVOKE ALL ON FUNCTION "public"."finish_invocation"(text, text, text, integer, timestamp WITH time zone, timestamp WITH time zone, text, smallint, boolean, boolean) FROM PUBLIC;

GRANT EXECUTE
  ON FUNCTION "public"."finish_invocation"(text, text, text, integer, timestamp WITH time zone, timestamp WITH time zone, text, smallint, boolean, boolean)
  TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."prune_invocation_data"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."prune_invocation_data"() TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."read_invocation_output"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."read_invocation_output"(text) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "private"."invocation_outputs" TO "postgres";

SELECT cron.schedule_in_database('prune-invocation-data', '23 * * * *', 'select public.prune_invocation_data()', 'postgres', NULL, true);
