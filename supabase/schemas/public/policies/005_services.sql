-- Row-level security for the service tables.
--
-- These govern the dashboard only. The discovery API and the gateway read
-- through service_role and apply their own filters.
--
-- No insert policy on either table: inserts go through publish_service, which
-- runs as service_role and validates the payload. A member who could insert
-- directly could skip the schema and category checks.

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
  with check (public.is_member(owner_id));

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