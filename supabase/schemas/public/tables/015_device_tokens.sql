-- device_tokens: one long-lived user token per signed-in machine.
--
-- Issued when the CLI exchanges an approved device code. It acts for a user,
-- not an owner, because publishing must record a person: the API resolves the
-- token to a user, then checks membership in the owner named by
-- X-Varis-Owner-Identifier on every request.
--
-- One row per machine rather than one per user, so signing in on a new laptop
-- does not sign out the old one, and a lost laptop's token can be revoked alone.
--
-- Never store the token. Only a hash and a short display prefix, the same as
-- agent_credentials.
create table public.device_tokens (
  id text primary key default private.generate_id('dvtk')
    constraint device_tokens_id_format
      check (id ~ '^var_dvtk_[0-9A-Za-z]{14}$'),

  user_id uuid not null references public.users (id) on delete cascade,

  -- The handshake that issued this token. Unique, because one approval issues
  -- one token. Set null if the handshake row is cleaned up later; the token
  -- outlives it by months.
  device_authorisation_id text unique
    references public.device_authorisations (id) on delete set null,

  -- SHA-256 hex of the var_dt_ token, via private.hash_secret. Unique, so
  -- resolving a bearer token is one indexed lookup.
  token_hash text not null unique
    constraint device_tokens_hash_format check (token_hash ~ '^[0-9a-f]{64}$'),

  -- The first characters of the token, in clear, so a list of signed-in
  -- machines is readable. Too short to help an attacker.
  display_prefix text not null
    constraint device_tokens_display_prefix_format
      check (display_prefix ~ '^var_dt_'),

  -- Copied from the handshake. What the developer sees when deciding which
  -- machine to sign out.
  device_name text not null
    constraint device_tokens_device_name_length
      check (char_length(device_name) between 1 and 128),

  created_at timestamptz not null default now(),

  -- Written by token resolution, at most once a day.
  last_used_at timestamptz,

  -- Sliding: 180 days after the last use. Token resolution pushes it forward,
  -- at most once a day, so a token in regular use never expires and an
  -- abandoned one does.
  expires_at timestamptz not null default now() + interval '180 days',

  -- Set by `varis logout`, and later by signing out a machine from the
  -- dashboard. Write-once, enforced by device_tokens_guard_update.
  revoked_at timestamptz
);

-- Token resolution looks up by hash. This one serves "list my machines" and
-- "revoke everything for this user".
create index device_tokens_user_id_idx
  on public.device_tokens (user_id)
  where revoked_at is null;

comment on table public.device_tokens is
  'CLI user tokens, one per signed-in machine. Prefix var_dt_. Hashed; expires 180 days after last use.';

comment on column public.device_tokens.display_prefix is
  'First characters of the token, in clear, so the dashboard can list machines.';
