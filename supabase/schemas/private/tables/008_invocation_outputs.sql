-- invocation_outputs: each successful output, encrypted, until an hour after
-- it's first returned, and never more than 24 hours after its invocation
-- finishes.
--
-- READ ONCE, WITH AN HOUR'S GRACE. The first read (the sync response itself,
-- a same-key retry, GET /v1/invocations/{id}, or the MCP get_invocation tool)
-- cuts expires_at to an hour later. The grace covers a response lost on the
-- way: Varis can't tell whether a read reached the agent. After that the
-- agent pays to run the call again, and a leaked key exposes at most a few
-- hours of outputs. An output nobody reads goes at 24 hours.
--
-- Encrypted in application code with AES-256-GCM under a key derived from
-- INVOCATION_DATA_KEY_V<n> (lib/crypto/output-encryption.ts). The database never
-- holds the key, so a leaked table or backup reveals nothing.
--
-- In private, which the API does not expose. finish_invocation writes it,
-- read_invocation_output reads it, and prune_invocation_data deletes rows past
-- expires_at. Row-level security is on with no policy; that advisor warning
-- stays on purpose.
--
-- An output larger than 4 MB of JSON isn't stored: a sync call delivers it
-- once, and a replay says it wasn't kept.
create table private.invocation_outputs (
  invocation_id text primary key
    references public.invocations (id) on delete cascade,

  -- base64 of iv (12 bytes) || auth tag (16 bytes) || ciphertext.
  ciphertext text not null,

  -- The n of the INVOCATION_DATA_KEY_V<n> that encrypted it, so outputs
  -- written before a rotation stay readable.
  key_version smallint not null
    constraint invocation_outputs_key_version_positive check (key_version > 0),

  -- When it was first returned. Set once; expires_at moves to an hour later.
  read_at timestamptz,

  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Drives prune_invocation_data.
create index invocation_outputs_expires_at_idx
  on private.invocation_outputs (expires_at);

alter table private.invocation_outputs enable row level security;

comment on table private.invocation_outputs is
  'Successful invocation outputs, encrypted in application code, kept an hour after first read, or 24 hours if never read.';
