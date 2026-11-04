-- supabase/schemas/invocations_functions.sql
--
-- Lifecycle for public.invocations. The gateway calls find_invocation_by_key
-- first, begin_invocation before it touches the provider, and
-- finish_invocation after. Nothing else writes to the table.

-- The row a previous call with this idempotency key created, or no row.
--
-- The gateway calls this first, before it validates input, checks the
-- service, or checks funds, so an agent at its limit can still collect a call
-- it already paid for. A key is reserved while its invocation runs and for 48
-- hours after it finishes; a row past that counts as released and isn't
-- returned, so the key starts a new call.
--
-- setof rather than a single row, so "no row" reaches the gateway as an empty
-- result instead of a row of nulls.
create or replace function public.find_invocation_by_key (
  arg_agent_id text,
  arg_idempotency_key text
) returns setof public.invocations
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select *
  from public.invocations
  where agent_id = arg_agent_id
    and idempotency_key = arg_idempotency_key
    and (completed_at is null or completed_at >= now() - interval '48 hours');
$$;

-- Accepts a call and holds its credits, or returns the row a previous call
-- with the same idempotency key already created.
--
-- Replay detection: compare the returned request_id to arg_request_id. If they
-- differ, this is a replay and the caller must return the recorded outcome
-- instead of invoking the provider. There is no separate boolean, because the
-- request_id already carries the answer.
--
-- THE HOLD IS PART OF BEGINNING. A new row and its hold commit together: if
-- hold_invocation_credits raises (insufficient_funds, a spend limit), the
-- insert rolls back with it. No row is left for a same-key retry to find, so
-- the retry after a top-up starts clean, and a consumer's funding problem
-- never appears in the provider's log. A free service holds nothing and is
-- never blocked. A replayed row is never held again.
create or replace function public.begin_invocation (
  arg_agent_id text,
  arg_service_id text,
  arg_idempotency_key text,
  arg_request_id text,
  arg_input_hash text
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

  -- A paid call locks the consumer's owner before anything else, in the
  -- same mode hold_invocation_credits uses. Taken first, it orders this
  -- call behind any other that holds or grants credits for the owner, so
  -- none of them can wait on each other in a cycle (see the lock comment in
  -- hold_invocation_credits).
  if let_service.price_credits > 0 then
    perform 1 from public.owners where id = let_agent.owner_id for no key update;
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
$$;

-- Mints the token a provider uses to report on this invocation, and returns
-- it raw: the only time it exists outside the provider. Called once, right
-- after begin_invocation inserts a new row. Valid until an hour past the
-- deadline; finish_invocation shortens that.
create or replace function public.issue_invocation_notification_token (
  arg_invocation_id text
) returns text
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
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
$$;

-- The invocation a notification token belongs to, or no row: a wrong token,
-- another invocation's token, and an expired token all look the same. The
-- caller hashes the token, so the raw value never reaches the database.
create or replace function public.authenticate_invocation_notification (
  arg_invocation_id text,
  arg_token_hash text
) returns setof public.invocations
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select i.*
  from private.invocation_notification_tokens as t
  join public.invocations as i on i.id = t.invocation_id
  where t.invocation_id = arg_invocation_id
    and t.token_hash = arg_token_hash
    and t.expires_at > now();
$$;

-- Records that the provider accepted the call and will finish later: its
-- `202 started` first answer, or a `started` notification. The first
-- acceptance counts; a later one changes nothing.
--
-- Returns the row in any state. The caller checks the status: a completion
-- notification can finish the call before the gateway gets here.
create or replace function public.accept_invocation (
  arg_invocation_id text,
  arg_estimated_completion_at timestamptz,
  arg_provider_message text
) returns public.invocations
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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
$$;

-- Records a running call's notification, and whatever progress came with it.
-- Each optional field overwrites the last value only when it's sent. A
-- notification for a call nobody accepted yet accepts it: the gateway may have
-- died before it could.
--
-- Returns the row in any state; a finished call is left as it is.
create or replace function public.record_invocation_progress (
  arg_invocation_id text,
  arg_progress_percent smallint,
  arg_estimated_completion_at timestamptz,
  arg_provider_message text
) returns public.invocations
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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
$$;

-- Moves a processing row to a terminal state.
--
-- Calling it twice with the same status returns the recorded row. Calling it
-- twice with different statuses raises, because that is a bug, not a retry.
-- Called only by finish_invocation; service_role has no execute right.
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

-- Ends an invocation: moves the money and finishes the row in one
-- transaction. The only way a call ends; the sync gateway and the
-- notification route both call it.
--
-- The row is locked first. If it's no longer processing, a duplicate or the
-- loser of a race, it comes back unchanged and nothing is written: settle and
-- fail both raise on a second call, so the early return is what makes this
-- safe to repeat.
--
-- arg_keep_if_accepted: the route's answer only stands if the provider
-- hasn't already accepted the call with a `started` notification. Checked
-- under the lock, so a notification and the gateway can't both win.
--
-- On success the output is stored when there is one: for 24 hours, or for an
-- hour when arg_output_delivered says the caller is returning it right now
-- (the sync response is its first read). A failure releases the hold and
-- writes no earning. Either way the notification token has an hour left, so
-- a duplicate completion still hears the call is over.
create or replace function public.finish_invocation (
  arg_invocation_id text,
  arg_status text,
  arg_failure_reason text,
  arg_provider_status_code integer,
  arg_provider_started_at timestamptz,
  arg_provider_completed_at timestamptz,
  arg_output_ciphertext text,
  arg_output_key_version smallint,
  arg_output_delivered boolean,
  arg_keep_if_accepted boolean
) returns public.invocations
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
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
$$;

-- Reads a stored output, while it's kept, or returns no row. The caller
-- decrypts it; the database never holds the key.
--
-- Reading counts: the first read cuts the output's life to an hour from now,
-- so it can be read again only within that hour. Later reads leave the hour
-- where it is.
create or replace function public.read_invocation_output (
  arg_invocation_id text
) returns table (ciphertext text, key_version smallint)
language sql
volatile
security definer
set search_path = private, pg_temp
as $$
  update private.invocation_outputs as o
  set read_at = coalesce (o.read_at, now()),
      expires_at = least (o.expires_at, now() + interval '1 hour')
  where o.invocation_id = arg_invocation_id
    and o.expires_at > now()
  returning o.ciphertext, o.key_version;
$$;

-- Hourly housekeeping for what invocations leave behind:
--
--   outputs   deleted once expires_at passes: an hour after the first read,
--             or 24 hours after the call ended if nobody read it
--   tokens    notification tokens deleted once expires_at passes: an hour
--             after the call ended
--   keys      released 48 hours after the call ended, so the partial unique
--             index stays small. begin_invocation and find_invocation_by_key
--             already treat such a key as released; this only tidies.
--
-- At most 10,000 rows of each per run, so a backlog clears over several runs
-- instead of holding locks for one long one. Returns the rows touched.
-- Scheduled from pg_cron as the job 'prune-invocation-data'.
create or replace function public.prune_invocation_data ()
returns integer
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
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
$$;

-- Fails every call that can no longer finish, and releases its hold, in one
-- statement. Three cases, checked in this order:
--
--   deadline_exceeded  still running past deadline_at, 24 hours after it
--                      began, however recently it reported
--   timeout            never accepted, five minutes after it began: the
--                      gateway died before the provider answered or before
--                      it could record the answer
--   provider_stopped_reporting     accepted, then silent for 300 seconds
--
-- A call accepted and still reporting is left alone, however long it runs.
--
-- Each hold is released through its own invocation, never by age, so a
-- running job's hold stays put. Failing is the release: public.balances stops
-- counting it, and no earning is written. Each expired call's notification
-- token gets an hour, so the provider's next report hears it's over.
--
-- Rows the gateway is finishing at the same moment are safe both ways:
-- finish_invocation locks the row and returns early once it's failed, and
-- this update skips a row that's no longer processing by the time it gets
-- the lock.
--
-- Returns the number of invocations expired. Scheduled from pg_cron every
-- minute as the job 'expire-stale-invocations'.
create or replace function public.expire_stale_invocations ()
returns integer
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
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
$$;

revoke all on function public.find_invocation_by_key (text, text) from public, anon, authenticated;
revoke all on function public.begin_invocation (text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.complete_invocation (text, text, text, integer, timestamptz, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.finish_invocation (text, text, text, integer, timestamptz, timestamptz, text, smallint, boolean, boolean) from public, anon, authenticated;
revoke all on function public.read_invocation_output (text) from public, anon, authenticated;
revoke all on function public.prune_invocation_data () from public, anon, authenticated;
revoke all on function public.expire_stale_invocations () from public, anon, authenticated;
revoke all on function public.issue_invocation_notification_token (text) from public, anon, authenticated;
revoke all on function public.authenticate_invocation_notification (text, text) from public, anon, authenticated;
revoke all on function public.accept_invocation (text, timestamptz, text) from public, anon, authenticated;
revoke all on function public.record_invocation_progress (text, smallint, timestamptz, text) from public, anon, authenticated;

grant execute on function public.find_invocation_by_key (text, text) to service_role;
grant execute on function public.begin_invocation (text, text, text, text, text) to service_role;
grant execute on function public.finish_invocation (text, text, text, integer, timestamptz, timestamptz, text, smallint, boolean, boolean) to service_role;
grant execute on function public.read_invocation_output (text) to service_role;
grant execute on function public.prune_invocation_data () to service_role;
grant execute on function public.expire_stale_invocations () to service_role;
grant execute on function public.issue_invocation_notification_token (text) to service_role;
grant execute on function public.authenticate_invocation_notification (text, text) to service_role;
grant execute on function public.accept_invocation (text, timestamptz, text) to service_role;
grant execute on function public.record_invocation_progress (text, smallint, timestamptz, text) to service_role;