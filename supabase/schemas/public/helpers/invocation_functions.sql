-- supabase/schemas/invocations_functions.sql
--
-- Lifecycle for public.invocations. The gateway calls begin_invocation before
-- it touches the provider, and complete_invocation after. Nothing else writes
-- to the table.

-- Accepts a call, or returns the row a previous call with the same
-- idempotency key already created.
--
-- Replay detection: compare the returned request_id to arg_request_id. If they
-- differ, this is a replay and the caller must return the recorded outcome
-- instead of invoking the provider. There is no separate boolean, because the
-- request_id already carries the answer.
create or replace function public.begin_invocation (
  arg_agent_id text,
  arg_service_id text,
  arg_idempotency_key text,
  arg_request_id text
) returns public.invocations
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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
    agent_owner_id,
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
$$;

-- Moves a processing row to a terminal state.
--
-- Calling it twice with the same status returns the recorded row, so a gateway
-- retry after a dropped connection is safe. Calling it twice with different
-- statuses raises, because that is a bug, not a retry.
create or replace function public.complete_invocation (
  arg_invocation_id text,
  arg_status text,
  arg_failure_reason text default null,
  arg_provider_status_code integer default null,
  arg_provider_started_at timestamptz default null,
  arg_provider_completed_at timestamptz default null
) returns public.invocations
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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
$$;

-- Closes out calls the gateway abandoned, on both tables.
--
-- The gateway settles or fails every call within the provider's 30-second
-- timeout. A call still open after five minutes means the process died
-- partway, and nothing else will ever close it:
--
--   invocations   a row left `processing` becomes `failed` with `timeout`,
--                 so a retry with the same key gets an answer instead of
--                 "still in progress" forever.
--   transactions  an invocation hold left `hold` becomes `failed`. Failing
--                 is the release: public.balances stops counting it. No
--                 earning is written, because only settlement pays the
--                 provider.
--
-- Holds are swept by their own age, not only through an expired invocation.
-- That also catches a hold whose settlement write failed after
-- complete_invocation recorded success. Failing it refunds a call the
-- provider delivered; rare, and accepted until the failure paths are built.
--
-- Invocation holds only. A payout is also held until its transfer confirms,
-- which can take days.
--
-- Returns the number of invocations expired. Scheduled from pg_cron every
-- five minutes as the job 'expire-stale-invocations'.
create or replace function public.expire_stale_invocations (
  arg_older_than interval default '00:05:00'
) returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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

  update public.transactions
  set status = 'failed',
      completed_at = now()
  where status = 'hold'
    and transaction_type = 'invocation'
    and held_at < now() - arg_older_than;

  return let_count;
end;
$$;

revoke all on function public.begin_invocation (text, text, text, text) from public, anon, authenticated;
revoke all on function public.complete_invocation (text, text, text, integer, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.expire_stale_invocations (interval) from public, anon, authenticated;

grant execute on function public.begin_invocation (text, text, text, text) to service_role;
grant execute on function public.complete_invocation (text, text, text, integer, timestamptz, timestamptz) to service_role;
grant execute on function public.expire_stale_invocations (interval) to service_role;