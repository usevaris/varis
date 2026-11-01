-- supabase/schemas/invocations.sql
--
-- "What happened?" One row per call an agent makes, whether or not money
-- moves. Money lives in `transactions`, which does not exist yet.

create table public.invocations (
  id text primary key default private.generate_id ('invk'),

  -- Who paid, or would have. Denormalised from agents.owner_id so that
  -- consumer history does not join through a revoked agent.
  agent_owner_id text not null references public.owners (id) on delete cascade,
  agent_id text not null references public.agents (id) on delete restrict,

  service_id text not null references public.services (id) on delete restrict,
  -- Denormalised from services.owner_id for provider-side history and metrics.
  provider_owner_id text not null references public.owners (id) on delete restrict,

  -- Varis-generated, one per accepted call. Returned to the agent and logged.
  request_id text not null,
  -- Client-supplied, scoped to the agent. Null once released: a key is
  -- reserved while its invocation runs and for 48 hours after it finishes,
  -- then begin_invocation frees it for a new call.
  idempotency_key text,

  -- HMAC-SHA256 of the canonical JSON input, keyed from INVOCATION_DATA_KEY_V<n>
  -- (see lib/crypto/input-hash.ts). A same-key retry with a different input is a
  -- conflict, not a replay. Null on rows from before the fingerprint, which
  -- match any input.
  input_hash text,

  -- Price snapshot at accept time. Not money movement, just what was quoted.
  -- Weekend 5 reads this instead of re-reading services.price_credits, which
  -- may have changed by settle time.
  price_credits integer not null,

  status text not null default 'processing',
  failure_reason text,
  provider_status_code integer,

  created_at timestamptz not null default now(),
  provider_started_at timestamptz,
  -- When the provider said it accepted the call and will finish later (a
  -- `202 started`). Once set, the route's own answer isn't the result:
  -- finish_invocation(arg_keep_if_accepted) leaves the row running. Null on
  -- every sync call.
  provider_accepted_at timestamptz,

  -- An accepted call's progress, from the provider's notifications. The
  -- sweeper fails an accepted call with provider_stopped_reporting once
  -- coalesce(last_provider_notification_at, provider_accepted_at) is 300
  -- seconds old.
  last_provider_notification_at timestamptz,
  progress_percent smallint,
  estimated_completion_at timestamptz,
  -- Plain text the provider chose, shown to agents as provider_message.
  provider_message text,

  -- The ceiling: the sweeper fails a call still running past it with
  -- deadline_exceeded. Multi-day jobs aren't supported.
  deadline_at timestamptz not null default now() + interval '24 hours',

  -- Whether finish_invocation stored this call's output. A success without a
  -- stored output (too large, or from before storage) replays as "not kept";
  -- one whose stored output is gone replays as 410 output_burnt.
  output_stored boolean not null default false,
  provider_completed_at timestamptz,
  completed_at timestamptz,

  constraint invocations_status_check check (
    status in ('processing', 'success', 'failed')
  ),

  constraint invocations_failure_reason_check check (
    failure_reason is null
    or failure_reason in (
      'provider_error', 'timeout', 'schema_violation', 'gateway_error',
      'provider_stopped_reporting', 'deadline_exceeded', 'output_too_large'
    )
  ),

  constraint invocations_progress_percent_check check (
    progress_percent between 0 and 100
  ),

  constraint invocations_provider_message_length_check check (
    char_length(provider_message) <= 160
  ),

  -- A failure always states why. A success never does.
  constraint invocations_failure_pairing_check check (
    (status = 'failed' and failure_reason is not null)
    or (status <> 'failed' and failure_reason is null)
  ),

  -- Terminal rows are timestamped. Processing rows are not.
  constraint invocations_completed_at_pairing_check check (
    (status = 'processing' and completed_at is null)
    or (status <> 'processing' and completed_at is not null)
  ),

  constraint invocations_price_credits_check check (price_credits >= 0)
);

-- The idempotency contract. Second write with the same key loses. Partial,
-- so released keys (null) never collide. Any `on conflict` against it must
-- repeat the `where`, or Postgres can't match the index.
create unique index invocations_agent_idempotency_key_idx
  on public.invocations (agent_id, idempotency_key)
  where idempotency_key is not null;

-- Finds keys due for release, 48 hours after their invocation finishes.
create index invocations_key_release_idx
  on public.invocations (completed_at)
  where idempotency_key is not null;

create unique index invocations_request_id_idx
  on public.invocations (request_id);

create index invocations_owner_created_at_idx
  on public.invocations (agent_owner_id, created_at desc);

create index invocations_service_created_at_idx
  on public.invocations (service_id, created_at desc);

create index invocations_provider_owner_created_at_idx
  on public.invocations (provider_owner_id, created_at desc);

-- Drives expire_stale_invocations. Partial, so it stays tiny.
create index invocations_processing_idx
  on public.invocations (created_at)
  where status = 'processing';

alter table public.invocations enable row level security;

-- Reads only. Every write goes through a security definer function, so there
-- are deliberately no insert, update, or delete policies.
create policy invocations_select_consumer on public.invocations
  for select to authenticated
  using (public.is_member (agent_owner_id));

create policy invocations_select_provider on public.invocations
  for select to authenticated
  using (public.is_member (provider_owner_id));