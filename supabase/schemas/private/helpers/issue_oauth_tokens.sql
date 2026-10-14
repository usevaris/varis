-- issue_oauth_tokens: a new access token and refresh token for one grant.
--
-- Shared by exchange_oauth_code (the first pair) and
-- rotate_oauth_refresh_token (every pair after). The current refresh hash
-- moves to previous_refresh_hash, so a replaced token used again is caught;
-- at code exchange it is null and stays null.
--
--   access   var_oat_, an agent_credentials row of type oauth, 1 hour
--   refresh  var_ort_, on the grant, 180 days from now
--
-- The caller has locked the grant row and checked it may issue.

create function private.issue_oauth_tokens(arg_grant_id text)
returns table (
  access_token text,
  refresh_token text,
  access_expires_at timestamptz
)
language plpgsql
volatile
set search_path = public, private
as $$
declare
  let_access text;
  let_refresh text;
  let_expires_at timestamptz := now() + interval '1 hour';
begin
  let_access := private.generate_secret('oat', 40);
  let_refresh := private.generate_secret('ort', 40);

  update public.oauth_grants as g
  set previous_refresh_hash = g.refresh_hash,
      refresh_hash = private.hash_secret(let_refresh),
      refresh_expires_at = now() + interval '180 days'
  where g.id = arg_grant_id;

  insert into public.agent_credentials (
    agent_id, credential_type, secret_hash, display_prefix, expires_at, grant_id
  )
  select
    g.agent_id,
    'oauth',
    private.hash_secret(let_access),
    -- var_oat_ and six characters, as agent keys show var_ak_ and six.
    substr(let_access, 1, 14),
    let_expires_at,
    g.id
  from public.oauth_grants as g
  where g.id = arg_grant_id;

  return query select let_access, let_refresh, let_expires_at;
end;
$$;

comment on function private.issue_oauth_tokens(text) is
  'Issues a 1-hour access token and a rotated 180-day refresh token for an OAuth grant.';
