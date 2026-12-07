-- approve_oauth_grant: the Approve button on the agent consent screen.
--
-- One agent per (owner, client). The first approval creates it, named after
-- the client's CIMD client_name. A later approval from the same client reuses
-- the active agent: it saves the limits the user just approved, keeps the
-- agent's name and categories, and revokes the agent's older grants, so the
-- client holds exactly one live connection.
--
-- Reconnecting after a revoke revives the agent rather than creating a new
-- one, because the agent row carries what the owner paid for: skill installs
-- belong to agents, and a new row would leave them behind. The agent revived
-- is the most recently revoked one with the same owner, client, and user who
-- approved; its older grants and tokens were revoked with it and stay
-- revoked, so the reconnect gets fresh credentials. Only OAuth agents come
-- back this way: an API-key agent has no client_id, so it never matches.
-- If no revoked agent matches, the approval creates a new one.
--
-- Returns the plaintext authorisation code. This is the only time it exists;
-- the consent screen puts it in the redirect and nowhere else.
--
-- arg_user_id comes from the session on the server (getUser()), never from
-- the form, and membership is checked here, the way create_agent checks
-- arg_created_by_user_id. Granted to service_role only.

create function public.approve_oauth_grant(
  arg_user_id uuid,
  arg_owner_id text,
  arg_client_id text,
  arg_client_name text,
  arg_redirect_uri text,
  arg_code_challenge text,
  arg_resource text,
  arg_daily_credit_limit integer,
  arg_per_call_credit_limit integer
)
returns table (
  code text,
  agent_id text,
  grant_id text
)
language plpgsql
volatile
security definer
set search_path = public, private
as $$
declare
  let_agent_id text;
  let_grant_id text;
  let_code text;
  let_name text;
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'user % is not a member of owner %',
      arg_user_id, arg_owner_id
      using errcode = '42501';
  end if;

  let_name := left(trim(coalesce(arg_client_name, '')), 128);
  if let_name = '' then
    raise exception 'client name cannot be empty' using errcode = '22023';
  end if;

  select a.id into let_agent_id
  from public.agents as a
  where a.owner_id = arg_owner_id
    and a.client_id = arg_client_id
    and a.revoked_at is null
  for update;

  if let_agent_id is null then
    -- Revive the last agent this user connected from this client. Two
    -- approvals racing to revive the same row: the second waits on the lock,
    -- then finds the row no longer revoked, so it falls through to the
    -- insert, which yields to the active agent below. If a concurrent
    -- approval created an active agent for this client in the meantime,
    -- reviving would break agents_owner_client_idx; that agent wins instead.
    begin
      update public.agents as a
      set revoked_at = null
      where a.id = (
        select r.id
        from public.agents as r
        where r.owner_id = arg_owner_id
          and r.client_id = arg_client_id
          and r.created_by_user_id = arg_user_id
          and r.revoked_at is not null
        order by r.revoked_at desc
        limit 1
        for update
      )
        and a.revoked_at is not null
      returning a.id into let_agent_id;
    exception when unique_violation then
      let_agent_id := null;
    end;
  end if;

  if let_agent_id is null then
    -- Two approvals racing for a new client: the loser's insert does nothing,
    -- and it picks up the winner's agent below.
    insert into public.agents as a (
      owner_id, name, created_by_user_id, client_id, client_name,
      daily_credit_limit, per_call_credit_limit, category_scope
    )
    values (
      arg_owner_id, let_name, arg_user_id, arg_client_id, let_name,
      arg_daily_credit_limit, arg_per_call_credit_limit, 'all'
    )
    on conflict (owner_id, client_id)
      where client_id is not null and revoked_at is null
      do nothing
    returning a.id into let_agent_id;
  end if;

  if let_agent_id is null then
    select a.id into let_agent_id
    from public.agents as a
    where a.owner_id = arg_owner_id
      and a.client_id = arg_client_id
      and a.revoked_at is null
    for update;
  end if;

  update public.agents as a
  set daily_credit_limit = arg_daily_credit_limit,
      per_call_credit_limit = arg_per_call_credit_limit,
      client_name = let_name
  where a.id = let_agent_id;

  -- A reconnect replaces every older connection from this client.
  perform private.revoke_oauth_grant(g.id)
  from public.oauth_grants as g
  where g.agent_id = let_agent_id
    and g.revoked_at is null;

  let_code := private.generate_secret('oac', 40);

  insert into public.oauth_grants as g (
    agent_id, client_id, redirect_uri, code_challenge, resource, code_hash
  )
  values (
    let_agent_id, arg_client_id, arg_redirect_uri, arg_code_challenge,
    arg_resource, private.hash_secret(let_code)
  )
  returning g.id into let_grant_id;

  return query select let_code, let_agent_id, let_grant_id;
end;
$$;

comment on function public.approve_oauth_grant is
  'Approves an OAuth client for an owner: creates or reuses its agent, saves the limits, revokes older grants, returns a one-time code.';
