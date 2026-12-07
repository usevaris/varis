-- github_deliveries: one row per push to a connected repository's default
-- branch, from the moment the webhook arrives until it's processed.
--
-- GitHub waits 10 seconds for an answer and never retries a failed delivery
-- on its own. So the webhook route records the push here and answers 202
-- before any real work, then processes it after the response. If that run
-- dies, the row stays pending, and the retry-github-deliveries job picks it up
-- on a later minute. Each push is processed from this row alone: the payload
-- isn't kept.
--
-- The key is GitHub's X-GitHub-Delivery GUID, which a manual redelivery
-- keeps, so a redelivered push is recognised and not processed twice.
--
-- A run claims the row before working on it (claim_github_delivery): a lease
-- in locked_until keeps the webhook's own run and the retry job from working
-- on it at once. attempts counts the claims; lib/github/deliveries.ts gives up
-- after a few.
--
-- Written only through the functions in public/helpers/github_deliveries.sql,
-- on service_role. RLS is on with no policies.
create table public.github_deliveries (
  -- X-GitHub-Delivery.
  id text primary key
    constraint github_deliveries_id_format check (id ~ '^[0-9A-Za-z-]{1,100}$'),

  installation_id bigint not null references public.github_installations (id),

  -- The owner the installation belonged to when the push arrived.
  owner_id text not null references public.owners (id) on delete cascade,

  repository_id bigint not null,
  -- owner/name, for check runs and emails.
  repository_full_name text not null
    constraint github_deliveries_repository_full_name_format
      check (repository_full_name ~ '^[^/\s]+/[^/\s]+$'),

  -- The pushed commit (the payload's `after`): SHA-1, or SHA-256 in a
  -- SHA-256 repository.
  head_sha text not null
    constraint github_deliveries_head_sha_format
      check (head_sha ~ '^([0-9a-f]{40}|[0-9a-f]{64})$'),
  ref text not null,

  -- Who pushed or merged: the webhook's sender. Matched to a Varis user by
  -- GitHub user ID, never by commit author email.
  sender_github_id bigint not null,
  sender_login text not null,

  -- The check run on head_sha, once created. Stored so a retry updates the
  -- same one rather than adding another.
  check_run_id bigint,

  -- The Varis user the sender matched, once known.
  publisher_user_id uuid references public.users (id),

  -- pending: not finished. done: finished, outcome says how. failed: gave up
  -- after too many attempts.
  status text not null default 'pending'
    constraint github_deliveries_status check (status in ('pending', 'done', 'failed')),

  -- How a finished delivery ended:
  --   accepted        the sender is a member; the push went to publishing.
  --   unknown_sender  no Varis user has linked the sender's GitHub account.
  --   not_member      the sender's Varis user isn't a member of the owner.
  outcome text
    constraint github_deliveries_outcome check (
      outcome in ('accepted', 'unknown_sender', 'not_member')
    ),

  attempts integer not null default 0
    constraint github_deliveries_attempts_non_negative check (attempts >= 0),
  -- While in the future, a run holds this delivery.
  locked_until timestamptz,
  -- Why the last attempt failed, for a human. Never shown to a creator.
  last_error text
    constraint github_deliveries_last_error_length check (char_length(last_error) <= 2000),

  received_at timestamptz not null default now(),
  completed_at timestamptz,

  constraint github_deliveries_finished_shape check (
    (status = 'pending') = (completed_at is null)
    and (status <> 'done' or outcome is not null)
  )
);

create index github_deliveries_pending_idx
  on public.github_deliveries (received_at)
  where status = 'pending';

-- A re-run names the check run, so rerun_github_delivery finds the delivery by it.
create index github_deliveries_check_run_id_idx
  on public.github_deliveries (check_run_id);

create index github_deliveries_installation_id_idx
  on public.github_deliveries (installation_id);

create index github_deliveries_owner_id_idx
  on public.github_deliveries (owner_id);

create index github_deliveries_publisher_user_id_idx
  on public.github_deliveries (publisher_user_id);

comment on table public.github_deliveries is
  'Pushes from the GitHub publishing app, recorded on arrival and processed after the webhook answers.';
