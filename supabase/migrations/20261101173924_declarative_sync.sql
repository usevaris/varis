SET local check_function_bodies = off;

SELECT cron.unschedule('expire-stale-invocations');

ALTER TABLE "public"."invocations"
  DROP CONSTRAINT "invocations_failure_reason_check";

DROP FUNCTION "public"."expire_stale_invocations"(interval);

CREATE TABLE "private"."invocation_notification_tokens" (
  "invocation_id" text                     NOT NULL,
  "token_hash"    text                     NOT NULL,
  "expires_at"    timestamp with time zone NOT NULL,
  "created_at"    timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "invocation_notification_tokens_pkey" PRIMARY KEY (invocation_id),
  CONSTRAINT "invocation_notification_tokens_token_hash_key" UNIQUE (token_hash)
);

ALTER TABLE "private"."invocation_notification_tokens"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."invocations"
  ADD COLUMN "last_provider_notification_at" timestamp WITH time zone;

ALTER TABLE "public"."invocations"
  ADD COLUMN "progress_percent" smallint;

ALTER TABLE "public"."invocations"
  ADD COLUMN "estimated_completion_at" timestamp WITH time zone;

ALTER TABLE "public"."invocations"
  ADD COLUMN "provider_message" text;

ALTER TABLE "public"."invocations"
  ADD COLUMN "deadline_at" timestamp WITH time zone NOT NULL DEFAULT (now() + '24:00:00'::interval);

CREATE OR REPLACE FUNCTION public.accept_invocation (
  arg_invocation_id           text,
  arg_estimated_completion_at timestamp with time zone,
  arg_provider_message        text
)
  RETURNS public.invocations
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_invocation public.invocations;
begin
  update public.invocations
  set provider_accepted_at = now(),
      last_provider_notification_at = now(),
      estimated_completion_at = arg_estimated_completion_at,
      provider_message = arg_provider_message
  where id = arg_invocation_id
    and status = 'processing'
    and provider_accepted_at is null
  returning * into let_invocation;

  if let_invocation.id is null then
    select * into let_invocation
    from public.invocations
    where id = arg_invocation_id;
  end if;

  if let_invocation.id is null then
    raise exception 'invocation_not_found' using errcode = 'P0002';
  end if;

  return let_invocation;
end;
$function$;

CREATE OR REPLACE FUNCTION public.authenticate_invocation_notification (
  arg_invocation_id text,
  arg_token_hash    text
)
  RETURNS SETOF public.invocations
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
  select i.*
  from private.invocation_notification_tokens as t
  join public.invocations as i on i.id = t.invocation_id
  where t.invocation_id = arg_invocation_id
    and t.token_hash = arg_token_hash
    and t.expires_at > now();
$function$;

CREATE OR REPLACE FUNCTION public.expire_stale_invocations()
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_count integer;
begin
  with let_expired as (
    update public.invocations as i
    set status = 'failed',
        failure_reason = case
          when i.deadline_at < now() then 'deadline_exceeded'
          when i.provider_accepted_at is null then 'timeout'
          else 'provider_stopped_reporting'
        end,
        completed_at = now()
    where i.status = 'processing'
      and (
        i.deadline_at < now()
        or (i.provider_accepted_at is null
          and i.created_at < now() - interval '5 minutes')
        or (i.provider_accepted_at is not null
          and coalesce (i.last_provider_notification_at, i.provider_accepted_at)
            < now() - interval '300 seconds')
      )
    returning i.id
  ),
  let_released as (
    update public.transactions as t
    set status = 'failed',
        completed_at = now()
    from let_expired as e
    where t.invocation_id = e.id
      and t.transaction_type = 'invocation'
      and t.status = 'hold'
    returning t.id
  ),
  let_tokens as (
    update private.invocation_notification_tokens as n
    set expires_at = least (n.expires_at, now() + interval '1 hour')
    from let_expired as e
    where n.invocation_id = e.id
    returning n.invocation_id
  )
  select count(*) into let_count from let_expired;

  return let_count;
end;
$function$;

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

  update private.invocation_notification_tokens
  set expires_at = least (expires_at, now() + interval '1 hour')
  where invocation_id = arg_invocation_id;

  return let_invocation;
end;
$function$;

CREATE OR REPLACE FUNCTION public.issue_invocation_notification_token (
  arg_invocation_id text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_deadline_at timestamptz;
  let_token text;
begin
  select deadline_at into let_deadline_at
  from public.invocations
  where id = arg_invocation_id;

  if let_deadline_at is null then
    raise exception 'invocation_not_found' using errcode = 'P0002';
  end if;

  let_token := private.generate_secret ('nt', 40);

  insert into private.invocation_notification_tokens (
    invocation_id, token_hash, expires_at
  )
  values (
    arg_invocation_id,
    private.hash_secret (let_token),
    let_deadline_at + interval '1 hour'
  );

  return let_token;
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
  let_tokens integer;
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

  delete from private.invocation_notification_tokens
  where invocation_id in (
    select t.invocation_id
    from private.invocation_notification_tokens as t
    where t.expires_at <= now()
    limit 10000
  );
  get diagnostics let_tokens = row_count;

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

  return let_outputs + let_tokens + let_keys;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_invocation_progress (
  arg_invocation_id           text,
  arg_progress_percent        smallint,
  arg_estimated_completion_at timestamp with time zone,
  arg_provider_message        text
)
  RETURNS public.invocations
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_invocation public.invocations;
begin
  update public.invocations
  set last_provider_notification_at = now(),
      provider_accepted_at = coalesce (provider_accepted_at, now()),
      progress_percent = coalesce (arg_progress_percent, progress_percent),
      estimated_completion_at =
        coalesce (arg_estimated_completion_at, estimated_completion_at),
      provider_message = coalesce (arg_provider_message, provider_message)
  where id = arg_invocation_id
    and status = 'processing'
  returning * into let_invocation;

  if let_invocation.id is null then
    select * into let_invocation
    from public.invocations
    where id = arg_invocation_id;
  end if;

  if let_invocation.id is null then
    raise exception 'invocation_not_found' using errcode = 'P0002';
  end if;

  return let_invocation;
end;
$function$;

ALTER TABLE "private"."invocation_notification_tokens"
  ADD CONSTRAINT "invocation_notification_tokens_invocation_id_fkey" FOREIGN KEY (invocation_id) REFERENCES public.invocations(id) ON DELETE CASCADE;

ALTER TABLE "public"."invocations"
  ADD CONSTRAINT "invocations_failure_reason_check"
    CHECK
    (((failure_reason IS NULL) OR (failure_reason = ANY (ARRAY['provider_error'::text, 'timeout'::text, 'schema_violation'::text, 'gateway_error'::text,
    'provider_stopped_reporting'::text, 'deadline_exceeded'::text]))));

ALTER TABLE "public"."invocations"
  ADD CONSTRAINT "invocations_progress_percent_check" CHECK (((progress_percent >= 0) AND (progress_percent <= 100)));

ALTER TABLE "public"."invocations"
  ADD CONSTRAINT "invocations_provider_message_length_check" CHECK ((char_length(provider_message) <= 160));

CREATE INDEX invocation_notification_tokens_expires_at_idx ON private.invocation_notification_tokens USING btree (expires_at);

COMMENT ON TABLE "private"."invocation_notification_tokens" IS 'Hashed per-invocation tokens providers use to report progress and results.';

COMMENT ON TABLE "private"."invocation_outputs" IS 'Successful invocation outputs, encrypted in application code, kept an hour after first read, or 24 hours if never read.';

REVOKE ALL ON FUNCTION "public"."accept_invocation"(text, timestamp WITH time zone, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."accept_invocation"(text, timestamp WITH time zone, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."authenticate_invocation_notification"(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."authenticate_invocation_notification"(text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."expire_stale_invocations"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."expire_stale_invocations"() TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."issue_invocation_notification_token"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."issue_invocation_notification_token"(text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."record_invocation_progress"(text, smallint, timestamp WITH time zone, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."record_invocation_progress"(text, smallint, timestamp WITH time zone, text) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "private"."invocation_notification_tokens" TO "postgres";

SELECT cron.schedule_in_database('expire-stale-invocations', '* * * * *', 'select public.expire_stale_invocations()', 'postgres', NULL, true);
