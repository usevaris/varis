-- rotate_oauth_refresh_token: the refresh_token grant at the token endpoint.
--
-- Every refresh returns a new refresh token and kills the old one (OAuth 2.1
-- section 4.3.1, required for clients without a secret). The old hash moves to
-- previous_refresh_hash. If it is presented again, someone copied it, and the
-- grant is revoked with every token it issued; the user reconnects.
--
-- Outcomes, which the route maps to RFC 6749 responses:
--
--   issued          a new access token and refresh token
--   invalid_grant   unknown, expired, replaced, revoked, a revoked agent, or
--                   another client's token
--   invalid_target  a resource was sent and it isn't the grant's (RFC 8707)
--
-- Granted to service_role only.

create function public.rotate_oauth_refresh_token(
  arg_refresh_hash text,
  arg_client_id text,
  arg_resource text
)
returns table (
  outcome text,
  access_token text,
  refresh_token text,
  access_expires_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = public, private
as $$
declare
  let_grant public.oauth_grants;
  let_agent_revoked_at timestamptz;
begin
  select * into let_grant
  from public.oauth_grants as g
  where g.refresh_hash = arg_refresh_hash
  for update;

  if let_grant.id is null then
    -- A replaced token, used again: revoke, whoever is asking.
    select * into let_grant
    from public.oauth_grants as g
    where g.previous_refresh_hash = arg_refresh_hash
    for update;

    if let_grant.id is not null then
      perform private.revoke_oauth_grant(let_grant.id);
    end if;

    return query select 'invalid_grant', null::text, null::text, null::timestamptz;
    return;
  end if;

  if let_grant.revoked_at is not null
    or now() >= let_grant.refresh_expires_at
    or let_grant.client_id <> arg_client_id
  then
    return query select 'invalid_grant', null::text, null::text, null::timestamptz;
    return;
  end if;

  if arg_resource is not null and arg_resource <> let_grant.resource then
    return query select 'invalid_target', null::text, null::text, null::timestamptz;
    return;
  end if;

  select a.revoked_at into let_agent_revoked_at
  from public.agents as a
  where a.id = let_grant.agent_id;

  if let_agent_revoked_at is not null then
    return query select 'invalid_grant', null::text, null::text, null::timestamptz;
    return;
  end if;

  return query
  select 'issued', t.access_token, t.refresh_token, t.access_expires_at
  from private.issue_oauth_tokens(let_grant.id) as t;
end;
$$;

comment on function public.rotate_oauth_refresh_token is
  'Rotates an OAuth refresh token: a new access token and refresh token. A replaced token used again revokes the grant.';
