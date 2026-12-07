-- skill_version_installs: every version an install has been moved to.
--
-- A row is written each time an agent receives a version it didn't have:
-- its first delivery and each update. Never deleted, and only usage_count
-- ever changes, so the newest row, by delivered_at, is the version the agent
-- has now, and the rows before it are its history. Downloading the version it already has
-- again writes nothing and charges nothing.
--
-- A paid delivery points to its charge (transaction_id): the install charge
-- on an install's first row, an update charge on the row it paid for. Free
-- deliveries leave it null. Unique, so one charge pays for one delivery.
create table public.skill_version_installs (
  id text primary key default private.generate_id('svin')
    constraint skill_version_installs_id_format check (id ~ '^var_svin_[0-9A-Za-z]{14}$'),

  fingerprint text not null references public.skill_installs (fingerprint) on delete restrict,

  skill_version_id text not null references public.skill_versions (id) on delete restrict,

  -- The buyer's skill_charge for this delivery; its earning points to it in
  -- turn (transactions.parent_transaction_id). Null when it was free.
  transaction_id text
    constraint skill_version_installs_transaction_unique unique
    references public.transactions (id) on delete restrict,

  -- The clock, not the transaction's start, so two rows written in one
  -- transaction still order.
  delivered_at timestamptz not null default clock_timestamp(),

  -- How many times the agent checked this copy for an update while on this
  -- version (public.record_skill_check_in). VARIS.md asks for a check before
  -- each task, so it estimates how often each version is used; summed over
  -- an install's rows, how often the skill is.
  usage_count integer not null default 0
    constraint skill_version_installs_usage_count_non_negative check (usage_count >= 0)
);

create index skill_version_installs_fingerprint_idx
  on public.skill_version_installs (fingerprint, delivered_at desc);

create index skill_version_installs_skill_version_id_idx
  on public.skill_version_installs (skill_version_id);

comment on table public.skill_version_installs is
  'Each version an install received, never edited. The newest row is what the agent has now.';
