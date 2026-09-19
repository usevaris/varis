SET local check_function_bodies = off;

CREATE TABLE "public"."invocations" (
  "owner_id"              text                     NOT NULL,
  "agent_id"              text                     NOT NULL,
  "service_id"            text                     NOT NULL,
  "provider_owner_id"     text                     NOT NULL,
  "request_id"            text                     NOT NULL,
  "idempotency_key"       text                     NOT NULL,
  "price_credits"         integer                  NOT NULL,
  "status"                text                     NOT NULL DEFAULT 'processing'::text,
  "failure_reason"        text,
  "provider_status_code"  integer,
  "created_at"            timestamp with time zone NOT NULL DEFAULT now(),
  "provider_started_at"   timestamp with time zone,
  "provider_completed_at" timestamp with time zone,
  "completed_at"          timestamp with time zone,
  CONSTRAINT "invocations_completed_at_pairing_check" CHECK ((((status = 'processing'::text) AND (completed_at IS NULL)) OR ((status <> 'processing'::text) AND (completed_at IS
    NOT NULL)))),
  CONSTRAINT "invocations_failure_pairing_check" CHECK ((((status = 'failed'::text) AND (failure_reason IS
    NOT NULL)) OR ((status <> 'failed'::text) AND (failure_reason IS NULL)))),
  CONSTRAINT "invocations_failure_reason_check"
    CHECK (((failure_reason IS NULL) OR (failure_reason = ANY (ARRAY['provider_error'::text, 'timeout'::text, 'schema_violation'::text])))),
  CONSTRAINT "invocations_price_credits_check" CHECK ((price_credits >= 0)),
  CONSTRAINT "invocations_status_check" CHECK ((status = ANY (ARRAY['processing'::text, 'success'::text, 'failed'::text]))),
  "id"                    text                     NOT NULL DEFAULT private.generate_id('invk'::text),
  CONSTRAINT "invocations_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."invocations"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.begin_invocation (
  arg_agent_id        text,
  arg_service_id      text,
  arg_idempotency_key text,
  arg_request_id      text
)
  RETURNS public.invocations
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_agent public.agents;
  let_service public.services;
  let_invocation public.invocations;
begin
  if arg_idempotency_key is null or length (arg_idempotency_key) = 0 then
    raise exception 'idempotency_key_required' using errcode = '22023';
  end if;

  select * into let_agent
  from public.agents
  where id = arg_agent_id;

  if let_agent.id is null then
    raise exception 'agent_not_found' using errcode = 'P0002';
  end if;

  if let_agent.revoked_at is not null then
    raise exception 'agent_revoked' using errcode = 'P0001';
  end if;

  select * into let_service
  from public.services
  where id = arg_service_id;

  if let_service.id is null then
    raise exception 'service_not_found' using errcode = 'P0002';
  end if;

  if let_service.status <> 'published' then
    raise exception 'service_not_invocable' using errcode = 'P0001';
  end if;

  insert into public.invocations (
    owner_id,
    agent_id,
    service_id,
    provider_owner_id,
    request_id,
    idempotency_key,
    price_credits
  )
  values (
    let_agent.owner_id,
    arg_agent_id,
    arg_service_id,
    let_service.owner_id,
    arg_request_id,
    arg_idempotency_key,
    let_service.price_credits
  )
  on conflict (agent_id, idempotency_key) do nothing
  returning * into let_invocation;

  -- Lost the race, or a genuine replay. Same handling either way.
  if let_invocation.id is null then
    select * into let_invocation
    from public.invocations
    where agent_id = arg_agent_id
      and idempotency_key = arg_idempotency_key;

    -- Same key, different service. The agent has a bug, and silently
    -- returning the other service's result would hide it.
    if let_invocation.service_id <> arg_service_id then
      raise exception 'idempotency_key_reuse' using errcode = '23505';
    end if;
  end if;

  return let_invocation;
end;
$function$;

CREATE OR REPLACE FUNCTION public.complete_invocation (
  arg_invocation_id         text,
  arg_status                text,
  arg_failure_reason        text                     DEFAULT NULL::text,
  arg_provider_status_code  integer                  DEFAULT NULL::integer,
  arg_provider_started_at   timestamp with time zone DEFAULT NULL::timestamp WITH time zone,
  arg_provider_completed_at timestamp with time zone DEFAULT NULL::timestamp WITH time zone
)
  RETURNS public.invocations
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_invocation public.invocations;
begin
  if arg_status not in ('success', 'failed') then
    raise exception 'invalid_terminal_status' using errcode = '22023';
  end if;

  update public.invocations
  set status = arg_status,
      failure_reason = arg_failure_reason,
      provider_status_code = coalesce (arg_provider_status_code, provider_status_code),
      provider_started_at = coalesce (arg_provider_started_at, provider_started_at),
      provider_completed_at = coalesce (arg_provider_completed_at, provider_completed_at),
      completed_at = now()
  where id = arg_invocation_id
    and status = 'processing'
  returning * into let_invocation;

  if let_invocation.id is not null then
    return let_invocation;
  end if;

  select * into let_invocation
  from public.invocations
  where id = arg_invocation_id;

  if let_invocation.id is null then
    raise exception 'invocation_not_found' using errcode = 'P0002';
  end if;

  if let_invocation.status <> arg_status
    or let_invocation.failure_reason is distinct from arg_failure_reason then
    raise exception 'invocation_already_completed' using errcode = 'P0001';
  end if;

  return let_invocation;
end;
$function$;

CREATE OR REPLACE FUNCTION public.expire_stale_invocations (
  arg_older_than interval DEFAULT '00:05:00'::interval
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_count integer;
begin
  with let_expired as (
    update public.invocations
    set status = 'failed',
        failure_reason = 'timeout',
        completed_at = now()
    where status = 'processing'
      and created_at < now() - arg_older_than
    returning id
  )
  select count(*) into let_count from let_expired;

  return let_count;
end;
$function$;

ALTER TABLE "public"."invocations"
  ADD CONSTRAINT "invocations_agent_id_fkey" FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE RESTRICT;

ALTER TABLE "public"."invocations"
  ADD CONSTRAINT "invocations_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;

ALTER TABLE "public"."invocations"
  ADD CONSTRAINT "invocations_provider_owner_id_fkey" FOREIGN KEY (provider_owner_id) REFERENCES public.owners(id) ON DELETE RESTRICT;

ALTER TABLE "public"."invocations"
  ADD CONSTRAINT "invocations_service_id_fkey" FOREIGN KEY (service_id) REFERENCES public.services(id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX invocations_agent_idempotency_key_idx ON public.invocations USING btree (agent_id, idempotency_key);

CREATE INDEX invocations_owner_created_at_idx ON public.invocations USING btree (owner_id, created_at DESC);

CREATE INDEX invocations_processing_idx ON public.invocations USING btree (created_at)
  WHERE (status = 'processing'::text);

CREATE INDEX invocations_provider_owner_created_at_idx ON public.invocations USING btree (provider_owner_id, created_at DESC);

CREATE UNIQUE INDEX invocations_request_id_idx ON public.invocations USING btree (request_id);

CREATE INDEX invocations_service_created_at_idx ON public.invocations USING btree (service_id, created_at DESC);

CREATE POLICY "invocations_select_consumer" ON "public"."invocations"
  FOR SELECT
  TO "authenticated"
  USING (public.is_member(owner_id));

CREATE POLICY "invocations_select_provider" ON "public"."invocations"
  FOR SELECT
  TO "authenticated"
  USING (public.is_member(provider_owner_id));

REVOKE ALL ON FUNCTION "public"."begin_invocation"(text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."begin_invocation"(text, text, text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."complete_invocation"(text, text, text, integer, timestamp WITH time zone, timestamp WITH time zone) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."complete_invocation"(text, text, text, integer, timestamp WITH time zone, timestamp WITH time zone) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."expire_stale_invocations"(interval) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."expire_stale_invocations"(interval) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."invocations" TO "anon", "authenticated", "postgres", "service_role";
