
-- agent_categories -----------------------------------------------------------

alter table agent_categories enable row level security;

create policy agent_categories_select on agent_categories
  for select
  to authenticated
  using (is_agent_member(agent_id));

-- Scope changes are a normal dashboard edit, unlike agent creation.
create policy agent_categories_insert on agent_categories
  for insert
  to authenticated
  with check (is_agent_member(agent_id));

create policy agent_categories_delete on agent_categories
  for delete
  to authenticated
  using (is_agent_member(agent_id));