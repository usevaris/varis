-- developer_keys: authenticates a human to management operations.
--
-- Hashed, because the developer sends it and Varis verifies. It is never
-- recoverable and is never used to sign anything. Request signing uses the
-- Varis Ed25519 private key, which providers verify with a published public
-- key, so no per-owner signing secret exists.
--
-- Scope is narrow on purpose: publish and update your own services, read your
-- own transactions. Nothing else.
create table public.developer_keys (
  id text primary key default private.generate_id('dkey'),
  owner_id text not null references public.owners(id) on delete cascade,
  created_by_user_id uuid not null references auth.users(id),
  name text not null,
  secret_hash text not null,
  display_prefix text not null,

  -- The default is every scope the key can hold, which is the wildcard
  -- behaviour a solo developer wants. Key resolution checks membership in this
  -- array from day one, so adding a scope picker later changes no downstream
  -- code. There is no UI for this in the MVP.
  scopes text[] not null default array['services:write', 'transactions:read'],

  last_used_at timestamptz,
  revoked_at timestamptz,
  -- Who revoked it. revoked_at alone records when but not by whom, which is the
  -- question asked first when a key is revoked unexpectedly.
  revoked_by_user_id uuid references auth.users(id),
  created_at timestamptz not null default now(),

  constraint developer_keys_scopes_not_empty
    check (cardinality(scopes) > 0),
  constraint developer_keys_revocation_consistent
    check (
      (revoked_at is null and revoked_by_user_id is null)
      or (revoked_at is not null and revoked_by_user_id is not null)
    )
);

create index developer_keys_owner_idx on public.developer_keys (owner_id)
  where revoked_at is null;

comment on table public.developer_keys is
  'Management credentials for the SDK and CLI. Hashed, capped at 10 active per owner.';