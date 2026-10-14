-- exchange_oauth_code: the authorization_code grant at the token endpoint.
--
-- The route hashes the code and passes s256(code_verifier) as
-- arg_code_challenge, so PKCE is one string comparison here. arg_resource is
-- the request's resource parameter, or null when the client sent none.
--
-- Outcomes, which the route maps to RFC 6749 responses:
--
--   issued          here are the tokens, exactly once
--   invalid_grant   unknown, expired, already used, revoked, or the client,
--                   redirect URI, or verifier doesn't match
--   invalid_target  a resource was sent and it isn't the grant's (RFC 8707)
--
-- A code used twice revokes its grant and every token it issued (OAuth 2.1
-- section 4.1.3): the second caller is a thief or the first one was. The
-- revocation commits, because this returns an outcome rather than raising.
--
-- The grant row is locked for the whole call, so two exchanges racing on one
-- code can't both succeed: the second waits, then sees code_used_at.
--
-- Granted to service_role only.

create function public.exchange_oauth_code(
  arg_code_hash text,
  arg_client_id text,
  arg_redirect_uri text,
  arg_code_challenge text,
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
  where g.code_hash = arg_code_hash
  for update;

  if let_grant.id is null then
    return query select 'invalid_grant', null::text, null::text, null::timestamptz;
    return;
  end if;

  if let_grant.code_used_at is not null then
    perform private.revoke_oauth_grant(let_grant.id);
    return query select 'invalid_grant', null::text, null::text, null::timestamptz;
    return;
  end if;

  if let_grant.revoked_at is not null
    or now() >= let_grant.code_expires_at
    or let_grant.client_id <> arg_client_id
    or let_grant.redirect_uri <> arg_redirect_uri
    or let_grant.code_challenge <> arg_code_challenge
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

  update public.oauth_grants as g
  set code_used_at = now()
  where g.id = let_grant.id;

  return query
  select 'issued', t.access_token, t.refresh_token, t.access_expires_at
  from private.issue_oauth_tokens(let_grant.id) as t;
end;
$$;

comment on function public.exchange_oauth_code is
  'Exchanges an OAuth authorisation code, once, for an access token and a refresh token. A reused code revokes the grant.';
