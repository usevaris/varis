-- Row-level security for the agent tables.
--
-- These govern the dashboard only. The gateway uses the secret key and bypasses
-- row-level security entirely, because it authorizes agents rather than users.
--
-- What is absent matters. No insert policy anywhere: agents and credentials are
-- created through create_agent, which runs with elevated rights from a route
-- handler. No select policy on secret_hash, because there is no column-level
-- select policy here at all, which means a compromised session can read the
-- hash. That is acceptable for SHA-256 over a 40 character random secret, and
-- it is why the secret is random rather than user-chosen.

-- agents ---------------------------------------------------------------------

alter table agents enable row level security;

create policy agents_select on agents
  for select
  to authenticated
  using (is_member(owner_id));

-- Renaming, changing limits, and revoking all happen through update. Revocation
-- is setting revoked_at, never a delete, so history stays attributable.
create policy agents_update on agents
  for update
  to authenticated
  using (is_member(owner_id))
  with check (is_member(owner_id));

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