-- agent_categories: which categories an agent may invoke.
--
-- Only consulted when the agent's category_scope is 'listed'. When the scope is
-- 'all', these rows are ignored, so a scope change does not lose them.
--
-- Scopes hang off the agent rather than the credential. Two reasons. Rotation
-- keeps the same agent record and the same limits, so scopes have to survive
-- it. And a consent screen creates the agent and its token together, so there
-- is no case where one credential on an agent has a different scope from
-- another.

create table agent_categories (
  agent_id text not null references agents (id) on delete cascade,
  category_slug text not null references service_categories (slug) on delete restrict,
  primary key (agent_id, category_slug)
);

comment on table agent_categories is
  'Category scope for agents with category_scope = listed. Ignored when scope is all.';