-- Row-level security for the GitHub publishing app's tables.
--
-- github_installations: members read their owner's connected accounts, for
-- the dashboard. Nobody writes through the browser: connecting goes through
-- connect_github_installation, after the callback proves the user can reach
-- the installation on GitHub, and the webhook records the rest.
--
-- github_deliveries: no policies. The webhook, the retry job, and the
-- functions in public/helpers/github_deliveries.sql reach it on service_role.
-- A creator sees each push's result as a check run on GitHub.

alter table public.github_installations enable row level security;

create policy github_installations_select_member
  on public.github_installations
  for select
  to authenticated
  using (public.is_member(owner_id));

alter table public.github_deliveries enable row level security;
