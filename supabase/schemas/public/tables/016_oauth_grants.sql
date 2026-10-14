-- oauth_grants: one row per approval on the agent consent screen.
--
-- An approval issues one authorisation code, and the code is exchanged for a
-- refresh token that rotates for the rest of the grant's life. Both belong to
-- the one approval, so they share this row rather than two tables. The access
-- tokens it issues live in agent_credentials, with grant_id pointing here, so
-- the gateway resolves them exactly like agent keys.
--
-- Reuse detection with one live refresh hash: a thief and the client both hold
-- the same refresh token. Whoever uses it first rotates it, which moves its
-- hash to previous_refresh_hash. Whoever uses it second matches
-- previous_refresh_hash, and the grant is revoked. Anything matching neither
-- column is invalid_grant.
--
-- Never store a code or token. Only SHA-256 hashes, via private.hash_secret.
-- Every write goes through approve_oauth_grant, exchange_oauth_code, and
-- rotate_oauth_refresh_token, on service_role. RLS is on with no policies.

create table public.oauth_grants (
  id text primary key default private.generate_id('ogrt')
    constraint oauth_grants_id_format check (id ~ '^var_ogrt_[0-9A-Za-z]{14}$'),

  agent_id text not null references public.agents (id) on delete cascade,

  -- The CIMD URL. Checked at every exchange and refresh.
  client_id text not null,

  -- Copied from the signed authorisation request, checked at code exchange.
  redirect_uri text not null,
  code_challenge text not null
    constraint oauth_grants_code_challenge_format
      check (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  -- The RFC 8707 resource the tokens are for. Checked at both token requests
  -- when the client sends one.
  resource text not null,

  -- The one authorisation code. Single use, 5 minutes.
  code_hash text not null unique
    constraint oauth_grants_code_hash_format check (code_hash ~ '^[0-9a-f]{64}$'),
  code_expires_at timestamptz not null default now() + interval '5 minutes',
  code_used_at timestamptz,

  -- The one live refresh token, and the one it replaced. Null until the code
  -- is exchanged.
  refresh_hash text unique
    constraint oauth_grants_refresh_hash_format
      check (refresh_hash ~ '^[0-9a-f]{64}$'),
  previous_refresh_hash text unique
    constraint oauth_grants_previous_refresh_hash_format
      check (previous_refresh_hash ~ '^[0-9a-f]{64}$'),
  -- 180 days, renewed on every rotation.
  refresh_expires_at timestamptz,

  constraint oauth_grants_refresh_shape check (
    (refresh_hash is null) = (refresh_expires_at is null)
    and (refresh_hash is null or code_used_at is not null)
  ),

  -- Kills the grant: no exchange, no refresh. Its access tokens are revoked
  -- in the same statement by private.revoke_oauth_grant.
  revoked_at timestamptz,

  created_at timestamptz not null default now()
);

create index oauth_grants_agent_id_idx on public.oauth_grants (agent_id);

alter table public.agent_credentials
  add constraint agent_credentials_grant_id_fkey
  foreign key (grant_id) references public.oauth_grants (id) on delete cascade;

comment on table public.oauth_grants is
  'One OAuth approval: its authorisation code, its live refresh token, and the one that token replaced.';
