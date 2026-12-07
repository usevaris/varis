-- skill_link_requests: a repository asking to take over a skill that's
-- published from the dashboard (L3).
--
-- A push holds a skill whose name matches one the owner uploaded. The push
-- can't update it on its own: that would let any connected repository
-- overwrite a skill. So the skill fails in that push, and this row asks the
-- owner. Approving links the skill to the push's repository, and the
-- repository's latest push publishes as the skill's next version. Declining
-- leaves the skill on the dashboard, and later pushes keep failing until the
-- owner approves or the repository renames it.
--
-- The repository, its name, and its installation are on the push. A later
-- push from the same repository moves the pending request to itself, so
-- each skill and repository has one pending request (request_skill_link).
create table public.skill_link_requests (
  id bigint generated always as identity primary key,

  skill_id text not null references public.skills (id) on delete cascade,

  -- The latest push that asked.
  github_delivery_id text not null references public.github_deliveries (id),

  status text not null default 'pending'
    constraint skill_link_requests_status check (status in ('pending', 'approved', 'declined')),
  decided_by_user_id uuid references public.users (id),
  decided_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint skill_link_requests_decided_shape check (
    (status = 'pending') = (decided_at is null)
    and (decided_at is null) = (decided_by_user_id is null)
  )
);

create index skill_link_requests_skill_id_idx
  on public.skill_link_requests (skill_id);

create index skill_link_requests_delivery_id_idx
  on public.skill_link_requests (github_delivery_id);

create index skill_link_requests_decided_by_user_id_idx
  on public.skill_link_requests (decided_by_user_id);

comment on table public.skill_link_requests is
  'A repository, through its latest push, asking to take over a dashboard-published skill. The owner approves or declines.';
