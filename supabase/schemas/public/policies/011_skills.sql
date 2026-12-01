-- Row-level security for the skill tables.
--
-- Members read their owner's skills and everything about them, for the
-- dashboard. Nobody writes through the browser: publishing goes through
-- publish_skill and the other functions in public/helpers/skills.sql, from a
-- verified push or the session. Agents reach skills through the MCP tools
-- and the API, on service_role.
--
-- The files themselves are in the private skills bucket, which only
-- service_role reaches.

alter table public.skills enable row level security;

create policy skills_select_member
  on public.skills
  for select
  to authenticated
  using (public.is_member(owner_id));

alter table public.skill_category_assignments enable row level security;

create policy skill_category_assignments_select_member
  on public.skill_category_assignments
  for select
  to authenticated
  using (exists (
    select 1 from public.skills as s
    where s.id = skill_id and public.is_member(s.owner_id)
  ));

alter table public.skill_versions enable row level security;

create policy skill_versions_select_member
  on public.skill_versions
  for select
  to authenticated
  using (exists (
    select 1 from public.skills as s
    where s.id = skill_id and public.is_member(s.owner_id)
  ));

alter table public.skill_link_requests enable row level security;

create policy skill_link_requests_select_member
  on public.skill_link_requests
  for select
  to authenticated
  using (exists (
    select 1 from public.skills as s
    where s.id = skill_id and public.is_member(s.owner_id)
  ));
