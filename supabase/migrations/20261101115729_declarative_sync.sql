SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."hold_invocation_credits"(text) FROM "service_role";

DROP INDEX "public"."invocations_agent_idempotency_key_idx";

ALTER TABLE "public"."invocations"
  DROP CONSTRAINT "invocations_failure_reason_check";

DROP FUNCTION "public"."admin_invocations_by_day"(uuid, integer);

DROP FUNCTION "public"."begin_invocation"(text, text, text, text);

ALTER TABLE "public"."invocations"
  ADD COLUMN "input_hash" text;

ALTER TABLE "public"."invocations"
  ALTER COLUMN "idempotency_key" DROP NOT NULL;

CREATE OR REPLACE FUNCTION public.admin_invocations_by_day (
  arg_user_id uuid,
  arg_days    integer
)
  RETURNS TABLE (
    day              date,
    total            bigint,
    success          bigint,
    failed           bigint,
    processing       bigint,
    provider_error   bigint,
    timeout          bigint,
    schema_violation bigint,
    gateway_error    bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_days integer := least(greatest(arg_days, 1), 365);
  let_today date := (now() at time zone 'utc')::date;
begin
  perform private.require_platform_admin(arg_user_id);

  return query
  with buckets as (
    select (let_today - g.offset_days) as bucket
    from generate_series(0, let_days - 1) as g (offset_days)
  ),
  calls as (
    select (i.created_at at time zone 'utc')::date as bucket,
      i.status as call_status,
      i.failure_reason as call_failure
    from public.invocations as i
    where (i.created_at at time zone 'utc')::date > let_today - let_days
  )
  select
    b.bucket,
    count(c.bucket),
    count(c.bucket) filter (where c.call_status = 'success'),
    count(c.bucket) filter (where c.call_status = 'failed'),
    count(c.bucket) filter (where c.call_status = 'processing'),
    count(c.bucket) filter (where c.call_failure = 'provider_error'),
    count(c.bucket) filter (where c.call_failure = 'timeout'),
    count(c.bucket) filter (where c.call_failure = 'schema_violation'),
    count(c.bucket) filter (where c.call_failure = 'gateway_error')
  from buckets as b
  left join calls as c on c.bucket = b.bucket
  group by b.bucket
  order by b.bucket desc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.begin_invocation (
  arg_agent_id        text,
  arg_service_id      text,
  arg_idempotency_key text,
  arg_request_id      text,
  arg_input_hash      text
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

  -- Release the key if its invocation finished more than 48 hours ago, so
  -- the insert below can take it. find_invocation_by_key already treats such
  -- a row as released; this makes the index agree.
  update public.invocations
  set idempotency_key = null
  where agent_id = arg_agent_id
    and idempotency_key = arg_idempotency_key
    and completed_at < now() - interval '48 hours';

  insert into public.invocations (
    agent_owner_id,
    agent_id,
    service_id,
    provider_owner_id,
    request_id,
    idempotency_key,
    input_hash,
    price_credits
  )
  values (
    let_agent.owner_id,
    arg_agent_id,
    arg_service_id,
    let_service.owner_id,
    arg_request_id,
    arg_idempotency_key,
    arg_input_hash,
    let_service.price_credits
  )
  -- The where repeats the partial index's predicate. Without it Postgres
  -- can't match the index and raises 42P10 on every insert.
  on conflict (agent_id, idempotency_key) where idempotency_key is not null
  do nothing
  returning * into let_invocation;

  -- Lost the race, or a genuine replay. Same handling either way.
  if let_invocation.id is null then
    select * into let_invocation
    from public.invocations
    where agent_id = arg_agent_id
      and idempotency_key = arg_idempotency_key;

    -- Same key, different service or input. The agent has a bug, and
    -- returning another call's outcome would hide it. A row without a hash
    -- predates the fingerprint and matches any input.
    if let_invocation.service_id <> arg_service_id
      or (let_invocation.input_hash is not null
        and let_invocation.input_hash is distinct from arg_input_hash)
    then
      raise exception 'idempotency_key_reuse' using errcode = '23505';
    end if;

    return let_invocation;
  end if;

  perform public.hold_invocation_credits (let_invocation.id);

  return let_invocation;
end;
$function$;

CREATE OR REPLACE FUNCTION public.find_invocation_by_key (
  arg_agent_id        text,
  arg_idempotency_key text
)
  RETURNS SETOF public.invocations
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select *
  from public.invocations
  where agent_id = arg_agent_id
    and idempotency_key = arg_idempotency_key
    and (completed_at is null or completed_at >= now() - interval '48 hours');
$function$;

ALTER TABLE "public"."invocations"
  ADD CONSTRAINT "invocations_failure_reason_check"
    CHECK (((failure_reason IS NULL) OR (failure_reason = ANY (ARRAY['provider_error'::text, 'timeout'::text, 'schema_violation'::text, 'gateway_error'::text]))));

CREATE UNIQUE INDEX invocations_agent_idempotency_key_idx ON public.invocations USING btree (agent_id, idempotency_key)
  WHERE (idempotency_key IS NOT NULL);

CREATE INDEX invocations_key_release_idx ON public.invocations USING btree (completed_at)
  WHERE (idempotency_key IS NOT NULL);

REVOKE ALL ON FUNCTION "public"."admin_invocations_by_day"(uuid, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_invocations_by_day"(uuid, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."begin_invocation"(text, text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."begin_invocation"(text, text, text, text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."find_invocation_by_key"(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."find_invocation_by_key"(text, text) TO "postgres", "service_role";
