-- skill_installs: one row per skill per agent that has it.
--
-- An install belongs to one agent, never to its owner (spec, "Installs"):
-- each of an owner's agents installs, and pays for, a skill on its own. Its
-- key is the fingerprint, `var_fgpt_`, which the agent's copy carries in
-- SKILL.md's `metadata` and LICENSE.txt. So a copy found anywhere traces
-- back to this row, and each skill an agent has carries a different one.
-- The fingerprint is never a credential: the agent's bearer token says who
-- is asking, and the fingerprint is checked against it.
--
-- What the agent has now is never stored here: it's the newest row in
-- skill_version_installs, and each paid row there points to its charge.
--
-- RENAMES (Q19). When the skill gets a successor, the install moves to it
-- for free on the next delivery: skill_id changes. If the agent already
-- installed the successor, that install is kept and this one is closed
-- (closed_at), so an agent never holds two live installs of one skill.
create table public.skill_installs (
  fingerprint text primary key default private.generate_id('fgpt')
    constraint skill_installs_fingerprint_format check (fingerprint ~ '^var_fgpt_[0-9A-Za-z]{14}$'),

  skill_id text not null references public.skills (id) on delete restrict,

  agent_id text not null references public.agents (id) on delete restrict,

  -- The member who installed it from the CLI or the dashboard. Null when the
  -- agent installed it itself, through get_skill.
  created_by_user_id uuid references public.users (id) on delete set null,

  -- Set when a rename found the agent already holding the successor's
  -- install. A closed install is never delivered again.
  closed_at timestamptz,

  created_at timestamptz not null default now()
);

-- One live install per skill per agent.
create unique index skill_installs_one_live_idx
  on public.skill_installs (skill_id, agent_id)
  where closed_at is null;

create index skill_installs_agent_id_idx on public.skill_installs (agent_id);

create index skill_installs_created_by_user_id_idx on public.skill_installs (created_by_user_id);

comment on table public.skill_installs is
  'One skill on one agent, keyed by the fingerprint its copy carries. The current version is the newest skill_version_installs row.';
