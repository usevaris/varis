-- owners: the economic entity.
--
-- Holds the balance, the services, the agents, and the Stripe accounts. An
-- owner is Crunchbase, Deloitte, or one solo developer. The shape does not
-- change with size.
--
-- Everything in the system points at an owner, never at a user.
create table owners (
  id text primary key default private.generate_id('ownr') constraint owners_id_format check (id ~ '^var_ownr_[0-9A-Za-z]{14}$'),
  name text not null constraint owners_name_not_blank check (length(trim(name)) > 0),

  -- The owner's public handle, the first half of a skill's `owner/name`.
  -- Globally unique. Null until a member picks it, which the dashboard asks
  -- for the first time they link GitHub, connect a repository, or upload a
  -- skill. public.suggest_owner_slug prefills it, from their GitHub username
  -- when they have one, and they may type another, such as their
  -- organisation's. Nothing sets it automatically, so no one member's
  -- username is baked into a workspace that later has several.
  --
  -- GitHub's username rules, lowercased, so every GitHub username fits:
  -- 1 to 39 characters, letters, digits, and hyphens, no hyphen at either
  -- end. Consecutive hyphens are allowed, because some older GitHub accounts
  -- have them.
  --
  -- Members may change it until the owner publishes a skill or a service;
  -- then owners_guard_slug locks it, because install commands and agents'
  -- files name it. owners_guard_slug also keeps reserved slugs
  -- (private.is_reserved_owner_slug) for Varis.
  slug text
    constraint owners_slug_unique unique
    constraint owners_slug_format check (
      slug ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$' and char_length(slug) <= 39
    ),

  -- Whether the owner's agents take paid skill updates (spec, "Consent"):
  --   always  charged and delivered. The default.
  --   agent_decides  the agent's accept_qualifying_update flag decides; no
  --                  flag means decline.
  --   never   not charged or delivered: agents keep the version they have.
  -- It covers qualifying and overhaul updates alike; free updates always
  -- deliver. No UI until /a/settings.
  allow_qualifying_update text not null default 'always'
    constraint owners_allow_qualifying_update check (allow_qualifying_update in ('always', 'agent_decides', 'never')),

  created_at timestamptz not null default now()
);

comment on table owners is 'The economic entity. Balance, services, agents, and Stripe accounts all hang off this.';

comment on column owners.slug is
  'Public handle in owner/name. Globally unique; locked once the owner publishes a skill or a service.';