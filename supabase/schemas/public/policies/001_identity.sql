-- Row-level security for the identity tables.
--
-- Every table reachable through PostgREST needs this. Without it, anyone
-- holding the publishable key reads the whole table, and the publishable key
-- ships in your browser bundle by design.
--
-- These policies govern the dashboard only. The gateway uses the secret key and
-- bypasses row-level security entirely, because it authorizes agents rather
-- than users and row-level security has no concept of an agent.
--
-- Note what is absent: no insert or delete policy on owners, users, or members.
-- Signup provisioning runs through handle_new_user as security definer, so the
-- client never inserts these rows directly. Anything not granted is denied.
-- owners ---------------------------------------------------------------------
alter table
  owners enable row level security;

-- create policy owners_select on owners for
-- select
--   to authenticated using (is_member(id));

create policy owners_update on owners for
update
  to authenticated using (is_member(id)) with check (is_member(id));

-- A member renames their owner or sets its slug, and changes nothing else.
-- The policy decides which rows; this grant decides which columns. Without it
-- a member could rewrite the id or any column added later. The slug's format,
-- uniqueness, and lock are the table's own constraints and
-- owners_guard_slug, so a direct write can't get around them.
revoke update on public.owners from anon, authenticated;
grant update (name, slug) on public.owners to authenticated;

create policy owners_select_published_providers on public.owners
  for select to authenticated
  using (
    exists (
      select 1
      from public.services s
      where s.owner_id = owners.id
        and s.status = 'published'
    ) or (is_member(id))
  );
-- users ----------------------------------------------------------------------
alter table
  users enable row level security;

-- A user reads only their own row. Reading a teammate's row is a post-MVP
-- concern that arrives with the org features.
create policy users_select_self on users for
select
  to authenticated using (
    id = (
      select
        auth.uid()
    )
  );

-- members --------------------------------------------------------------------
alter table
  members enable row level security;

-- is_member is security definer, so this does not recurse.
create policy members_select on members for
select
  to authenticated using (is_member(owner_id));

-- service_categories ---------------------------------------------------------
alter table
  service_categories enable row level security;

-- Public reference data. Readable without a session so the docs site and the
-- publish form can render it.
create policy service_categories_select on service_categories for
select
  to anon,
  authenticated using (true);