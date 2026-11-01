-- invocation_notification_tokens: the bearer token a provider uses to report
-- on one invocation at POST /v1/invocations/{invocation_id}/notifications.
--
-- var_nt_ and 40 characters, from private.generate_secret('nt'). Sent to the
-- provider in X-Varis-Notification-Token with the call. Varis-internal: the
-- SDK carries it, and developers never see or manage it. Stored hashed with
-- private.hash_secret, like every other credential.
--
-- One per invocation. Valid until an hour after the invocation finishes, so a
-- duplicate completion still authenticates and hears it's over, and never
-- past an hour after its deadline. issue_invocation_notification_token writes
-- it, finish_invocation and expire_stale_invocations shorten it, and
-- prune_invocation_data deletes it once expired.
--
-- In private, which the API does not expose. Row-level security is on with
-- no policy; that advisor warning stays on purpose.
create table private.invocation_notification_tokens (
  invocation_id text primary key
    references public.invocations (id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Drives prune_invocation_data.
create index invocation_notification_tokens_expires_at_idx
  on private.invocation_notification_tokens (expires_at);

alter table private.invocation_notification_tokens enable row level security;

comment on table private.invocation_notification_tokens is
  'Hashed per-invocation tokens providers use to report progress and results.';
