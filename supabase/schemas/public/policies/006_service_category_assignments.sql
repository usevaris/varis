-- Row-level security for service_category_assignments.
--
-- In its own file because the declarative diff engine resolves dependencies
-- across files but not within one. A single policy file spanning two tables is
-- a recurring source of "relation does not exist" during shadow load.

alter table public.service_category_assignments enable row level security;

create policy service_category_assignments_select_member
  on public.service_category_assignments
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.services s
      where s.id = service_category_assignments.service_id
        and (public.is_member(s.owner_id) or (s.status = 'published'))
    )
  );
  

create policy service_category_assignments_insert_member
  on public.service_category_assignments
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.services s
      where s.id = service_category_assignments.service_id
        and public.is_member(s.owner_id)
    )
  );

create policy service_category_assignments_delete_member
  on public.service_category_assignments
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.services s
      where s.id = service_category_assignments.service_id
        and public.is_member(s.owner_id)
    )
  );