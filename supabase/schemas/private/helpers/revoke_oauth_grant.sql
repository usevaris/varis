-- revoke_oauth_grant: kills one OAuth approval and every access token it
-- issued, in one call.
--
-- Called by approve_oauth_grant (a reconnect replaces older grants),
-- exchange_oauth_code (a code used twice), and rotate_oauth_refresh_token (a
-- replaced refresh token used again). Already-revoked rows keep their
-- original revoked_at.

create function private.revoke_oauth_grant(arg_grant_id text)
returns void
language sql
volatile
set search_path = public
as $$
  update public.oauth_grants
  set revoked_at = now()
  where id = arg_grant_id
    and revoked_at is null;

  update public.agent_credentials
  set revoked_at = now()
  where grant_id = arg_grant_id
    and revoked_at is null;
$$;

comment on function private.revoke_oauth_grant(text) is
  'Revokes an OAuth grant and its access tokens.';
