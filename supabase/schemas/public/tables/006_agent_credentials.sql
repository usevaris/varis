-- agent_credentials: bearer tokens that resolve to an agent.
--
-- One table for both issuance paths. A bearer token is a bearer token, and both
-- paths need the same three things: match the credential, find the agent, check
-- revocation. Two tables would mean two lookup paths in the gateway, and they
-- would drift.
--
-- Rotation is why this is separate from agents. Rotating means a new credential
-- against the same agent record, keeping the same limits, the same category
-- scope, and the same transaction history.
--
-- Never store the secret. Only a hash and a short display prefix.

create table agent_credentials (
  id text primary key default private.generate_id('cred')
    constraint agent_credentials_id_format check (id ~ '^var_cred_[0-9A-Za-z]{14}$'),

  agent_id text not null references agents (id) on delete cascade,

  -- 'key'   minted in the dashboard, no expiry, for headless and custom agents
  -- 'oauth' an access token, issued by the token endpoint for one
  --         oauth_grants row
  credential_type text not null
    constraint agent_credentials_type_valid check (credential_type in ('key', 'oauth')),

  -- SHA-256 hex of the full secret. Unique so the gateway does one indexed
  -- lookup on the hash rather than scanning.
  --
  -- SHA-256 rather than bcrypt on purpose. Bcrypt is slow by design, which is
  -- right for passwords because humans choose weak ones. These secrets are 40
  -- random characters, so there is nothing to brute force, and a slow hash
  -- would tax every single invocation.
  secret_hash text not null unique
    constraint agent_credentials_hash_format check (secret_hash ~ '^[0-9a-f]{64}$'),

  -- The first characters of the secret, in clear. You cannot show the secret
  -- again, and a list of hashes is unreadable, so this is what the dashboard
  -- renders and what the owner matches against their config file when deciding
  -- which credential to revoke. Too short to help an attacker.
  display_prefix text not null,

  -- OAuth only. Null means no expiry, which is every key.
  expires_at timestamptz,
   constraint agent_credentials_expiry_shape check (
    credential_type = 'oauth' or expires_at is null
  ),

  -- The approval an OAuth access token was issued under, so revoking the
  -- grant revokes its tokens. The foreign key is added in
  -- 016_oauth_grants.sql, which creates the table it points at.
  grant_id text,
  constraint agent_credentials_grant_shape check (
    (credential_type = 'oauth') = (grant_id is not null)
  ),

  revoked_at timestamptz,

  -- Written by the gateway. Useful for spotting credentials nobody uses, which
  -- are the ones worth revoking.
  last_used_at timestamptz,

  created_at timestamptz not null default now()
);

create index agent_credentials_agent_id_idx on agent_credentials (agent_id);

create index agent_credentials_grant_id_idx on agent_credentials (grant_id)
  where grant_id is not null;

comment on table agent_credentials is
  'Bearer tokens resolving to an agent. Both API keys and OAuth tokens live here.';

comment on column agent_credentials.display_prefix is
  'First characters of the secret, in clear, so the dashboard can list credentials.';