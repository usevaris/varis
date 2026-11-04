SET local check_function_bodies = off;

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
$function$;

CREATE OR REPLACE FUNCTION public.hold_invocation_credits (
  arg_invocation_id text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_invocation public.invocations;
  let_available bigint;
  let_fee integer;
  let_credits integer;
  let_violation text;
  let_transaction_id text;
begin
  select * into let_invocation
  from public.invocations
  where id = arg_invocation_id;

  if let_invocation.id is null then
    raise exception 'invocation_not_found' using errcode = 'P0002';
  end if;

  -- Free service. No commitment, no row.
  if let_invocation.price_credits = 0 then
    return null;
  end if;

  -- What the buyer pays. Limits and the balance are checked against this,
  -- never the bare price: a limit set to exactly the price cannot cover the
  -- fee.
  let_fee := private.fee_credits(let_invocation.price_credits);
  let_credits := let_invocation.price_credits + let_fee;

  -- THE LOCK. Serializes every credit-spending call for this owner.
  --
  -- Without it two concurrent invocations each read a balance that covers
  -- them, neither sees the other's hold, both pass, and the owner goes
  -- negative. Held until the surrounding transaction commits.
  --
  -- `for no key update`, not `for update`: the invocation's insert already
  -- holds the foreign key's share lock on this row, in this transaction and
  -- in every concurrent one. `for update` conflicts with that share lock, so
  -- two calls each waited for the other's and deadlocked. `for no key
  -- update` doesn't, yet still excludes another hold and the `for update`
  -- that grants, top-ups, and payouts take. begin_invocation takes this lock
  -- before its insert, so here it's normally held already.
  perform 1 from public.owners
  where id = let_invocation.agent_owner_id
  for no key update;

  let_violation := private.agent_spend_limit_violation(
    let_invocation.agent_id, let_credits
  );
  if let_violation is not null then
    raise exception using
      errcode = '22023',
      message = let_violation,
      detail = 'Re-checked under lock after the pre-check passed.';
  end if;

  select available_credits into let_available
  from public.balances
  where owner_id = let_invocation.agent_owner_id;

  if coalesce(let_available, 0) < let_credits then
    raise exception 'insufficient_funds'
      using errcode = '22023',
            detail = (let_credits - coalesce(let_available, 0))::text;
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, invocation_id, held_at
  )
  values (
    let_invocation.agent_owner_id, 'invocation', -let_credits, let_credits, let_fee,
    'hold', arg_invocation_id, now()
  )
  returning id into let_transaction_id;

  return let_transaction_id;
end;
$function$;
