-- device_authorisations: the short-lived handshake behind `varis login`.
--
-- The OAuth 2.0 device authorisation grant (RFC 8628). The CLI asks for a
-- device code and a user code, prints the user code, and polls with the device
-- code. The developer signs in to the dashboard at usevaris.com/a/authorisation/device, enters the
-- user code, and approves or denies. Once approved, the next poll exchanges the
-- device code for a device token, exactly once.
--
-- Two codes because they do different jobs. The device code is a bearer secret
-- the CLI holds and nobody types, so it is long and stored only as a hash. The
-- user code is typed by a human, so it is short and stored in clear. Guessing
-- one is useless without a signed-in dashboard session on the same account.
--
-- Expiry is not a status. A row past expires_at is expired whatever its status
-- says, so no job has to sweep rows into an "expired" state, and the token
-- endpoint answers expired_token from the timestamp alone.
--
-- Rows are never deleted by the application. A cleanup job can drop old ones
-- later; nothing references them except device_tokens, which lets go on delete.
create table public.device_authorisations (
  id text primary key default private.generate_id('dvau')
    constraint device_authorisations_id_format
      check (id ~ '^var_dvau_[0-9A-Za-z]{14}$'),

  -- SHA-256 hex of the device code, via private.hash_secret. Unique, so the
  -- token endpoint's poll is one indexed lookup.
  device_code_hash text not null unique
    constraint device_authorisations_hash_format
      check (device_code_hash ~ '^[0-9a-f]{64}$'),

  -- Eight characters from RFC 8628's base-20 alphabet: no vowels, so a code
  -- cannot spell a word, and no digits, so 0 and O never meet. Stored
  -- normalised, without the dash the CLI prints (WDJB-MJHT is stored
  -- WDJBMJHT). Input is uppercased and stripped of punctuation before lookup.
  user_code text not null
    constraint device_authorisations_user_code_format
      check (user_code ~ '^[BCDFGHJKLMNPQRSTVWXZ]{8}$'),

  -- 'pending'   waiting for the developer at usevaris.com/a/authorisation/device
  -- 'approved'  approved, token not yet collected by the CLI
  -- 'denied'    the developer said no
  -- 'consumed'  the CLI exchanged the device code for a token
  --
  -- Transitions are enforced by device_authorisations_guard_update.
  status text not null default 'pending'
    constraint device_authorisations_status_valid
      check (status in ('pending', 'approved', 'denied', 'consumed')),

  -- The developer who approved or denied. Null while pending. The token is
  -- issued to this user, so it is never taken from the CLI's request.
  user_id uuid references public.users (id) on delete cascade,

  -- Shown on the approval page, so the developer can tell their own laptop
  -- from a request they did not start. The CLI sends the machine's hostname.
  -- Copied onto the device token on exchange.
  device_name text not null
    constraint device_authorisations_device_name_length
      check (char_length(device_name) between 1 and 128),

  -- Seconds the CLI must wait between polls. Starts at RFC 8628's default of 5
  -- and grows by 5 on each slow_down answer.
  polling_interval_seconds integer not null default 5
    constraint device_authorisations_interval_positive
      check (polling_interval_seconds > 0),

  -- Written on every poll. A poll sooner than polling_interval_seconds after
  -- this gets slow_down.
  last_polled_at timestamptz,

  expires_at timestamptz not null default now() + interval '10 minutes',

  -- When the developer approved or denied.
  decided_at timestamptz,
  -- When the CLI collected its token.
  consumed_at timestamptz,

  created_at timestamptz not null default now(),

  -- The columns each status requires, so a row can never claim to be approved
  -- without saying by whom and when.
  constraint device_authorisations_status_shape check (
    case status
      when 'pending' then
        user_id is null and decided_at is null and consumed_at is null
      when 'approved' then
        user_id is not null and decided_at is not null and consumed_at is null
      when 'denied' then
        user_id is not null and decided_at is not null and consumed_at is null
      when 'consumed' then
        user_id is not null and decided_at is not null
          and consumed_at is not null
    end
  )
);

-- The approval page looks up a pending code. Unique among pending rows only,
-- so a code can be reused once its old row is decided. An expired row that was
-- never decided stays pending and keeps its code, which costs nothing at 20^8
-- codes; the generator retries on a collision.
create unique index device_authorisations_pending_user_code_idx
  on public.device_authorisations (user_code)
  where status = 'pending';

create index device_authorisations_user_id_idx
  on public.device_authorisations (user_id);

comment on table public.device_authorisations is
  'RFC 8628 device authorisation handshake behind varis login. Short-lived; expiry comes from expires_at.';

comment on column public.device_authorisations.user_code is
  'Normalised: uppercase, no dash. The CLI displays it as XXXX-XXXX.';
