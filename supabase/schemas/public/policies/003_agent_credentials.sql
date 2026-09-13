-- agent_credentials ----------------------------------------------------------

alter table agent_credentials enable row level security;

create policy agent_credentials_select on agent_credentials
  for select
  to authenticated
  using (is_agent_member(agent_id));

-- Revoking a credential is an update on revoked_at.
create policy agent_credentials_update on agent_credentials
  for update
  to authenticated
  using (is_agent_member(agent_id))
  with check (is_agent_member(agent_id));
