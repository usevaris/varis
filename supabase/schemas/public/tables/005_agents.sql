-- agents: the spending profile.
--
-- An agent is a row, not a piece of software. Claude Desktop is not the agent.
-- It is software holding a credential that points at this row.
--
-- What lives here: who pays, what the limits are, and whether it still works.
-- Everything downstream reads this and nothing else, which is what lets a third
-- issuance path arrive later without touching the gateway.
--
-- Balance lives on the owner. Limits live here. A limit is a policy check
-- against the owner's shared pool, never a partition of it. Partitioning would
-- give the agent a balance, and a balance is the first step toward an agent
-- having economic identity of its own.
--
-- Two ways this row gets created:
--
--   API key   The owner fills a dashboard form. Agent and credential are
--             written together in one transaction.
--   OAuth     The consent screen collects limits and creates or reuses the
--             agent at approval (approve_oauth_grant). Tokens follow at code
--             exchange, one oauth_grants row per approval.
--
-- Both end here. The gateway cannot tell them apart.

create table agents (
  id text primary key default private.generate_id('agnt')
    constraint agents_id_format check (id ~ '^var_agnt_[0-9A-Za-z]{14}$'),

  owner_id text not null references owners (id) on delete cascade,

  name text not null
    constraint agents_name_not_blank check (length(trim(name)) > 0),

  -- Attribution only, never authorization. Which human clicked the button.
  -- Nullable because an OAuth agent is created by a flow, and because a user
  -- can be deleted while their agents keep running for the org.
  created_by_user_id uuid references users (id) on delete set null,

  -- Client identity belongs to the agent, not the credential. Connecting from
  -- Claude and from ChatGPT creates two agents with separate limits and separate
  -- revocation, even from the same machine.
  client_id text,
  client_name text,

  -- Null means no limit. Null reads clearer than a sentinel zero, and the
  -- gateway check becomes `limit is null or spend + price <= limit`.
  daily_credit_limit integer
    constraint agents_daily_limit_positive check (daily_credit_limit > 0),
  per_call_credit_limit integer
    constraint agents_per_call_limit_positive check (per_call_credit_limit > 0),

  -- 'all' lets the agent invoke any category. 'listed' restricts it to the rows
  -- in agent_categories.
  --
  -- This column exists so an empty agent_categories table cannot fail open. A
  -- scope of 'listed' with zero rows means the agent can invoke nothing, which
  -- is the safe reading. Without this column, zero rows would be ambiguous.
  category_scope text not null default 'all'
    constraint agents_category_scope_valid check (category_scope in ('all', 'listed')),

  -- Revocation is a state read at invocation time, never a deletion. The row
  -- survives so its transaction history stays attributable.
  revoked_at timestamptz,

  created_at timestamptz not null default now()
);

create index agents_owner_id_idx on agents (owner_id);

-- One active agent per OAuth client per owner. Revoked agents fall outside
-- the index, so a user can reconnect a client after revoking its agent.
create unique index agents_owner_client_idx
  on public.agents (owner_id, client_id)
  where client_id is not null and revoked_at is null;

comment on table agents is
  'The spending profile a credential resolves to. Owner, limits, revocation.';

comment on column agents.category_scope is
  'all: any category. listed: only rows in agent_categories. Prevents an empty scope from failing open.';