-- Row-level security for the service tables.
--
-- These govern the dashboard only. The discovery API and the gateway read
-- through service_role and apply their own filters.
--
-- The dashboard writes drafts straight through the browser client, so members
-- can insert, update, and delete their owner's rows. Going live goes through
-- publish_service, which validates and hashes the content.
--
-- created_by_user_id must be the caller on insert, so a client cannot attribute
-- a service to someone else. services_guard_update stops it changing later.

-- services --------------------------------------------------------------------

alter table public.services enable row level security;

create policy services_select_member
  on public.services
  for select
  to authenticated
  using ((public.is_member(owner_id) or (status = 'published')));

create policy services_insert_member
  on public.services
  for insert
  to authenticated
  with check (
    public.is_member(owner_id)
    and created_by_user_id = (select auth.uid())
  );

create policy services_update_member
  on public.services
  for update
  to authenticated
  using (public.is_member(owner_id))
  with check (public.is_member(owner_id));

create policy services_delete_member
  on public.services
  for delete
  to authenticated
  using (public.is_member(owner_id));