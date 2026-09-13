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
