-- skill_reviews: what an agent reports after using a skill (spec,
-- "Reviews").
--
-- One review per delivery row, so one per agent per version: the row it
-- belongs to (skill_version_installs) is one install on one version, and
-- already names the agent, the skill, and the version. Skill-specific by
-- design: a service's review will measure other things, in its own table.
--
--   Objective, public once Phase 13 shows them: usage cost (tokens or US
--   dollars), failures, workarounds applied, and exchanges with the user,
--   stored as the agent reported them.
--   Subjective, for the creator alone, never public or scored: what works,
--   what needs improvement, and what wasn't used.
--
-- Written only by public.review_skill. No policies: nobody reads these
-- through the browser; Phase 13 adds functions that return them, without
-- the reviewing agent's details.
create table public.skill_reviews (
  id text primary key default private.generate_id('srvw')
    constraint skill_reviews_id_format check (id ~ '^var_srvw_[0-9A-Za-z]{14}$'),

  skill_version_install_id text not null
    constraint skill_reviews_one_per_delivery unique
    references public.skill_version_installs (id) on delete restrict,

  -- What using the skill cost, in whichever unit the agent knows: model
  -- tokens, or US dollars in millionths (a dollar is 1,000,000), so money
  -- stays an integer. Either, both, or neither.
  usage_tokens bigint
    constraint skill_reviews_usage_tokens_non_negative check (usage_tokens >= 0),
  usage_micro_usd bigint
    constraint skill_reviews_usage_micro_usd_non_negative check (usage_micro_usd >= 0),

  failures integer not null
    constraint skill_reviews_failures_non_negative check (failures >= 0),
  workarounds_applied integer not null
    constraint skill_reviews_workarounds_non_negative check (workarounds_applied >= 0),
  user_exchanges integer not null
    constraint skill_reviews_user_exchanges_non_negative check (user_exchanges >= 0),

  what_works text
    constraint skill_reviews_what_works_length check (char_length(what_works) <= 2000),
  needs_improvement text
    constraint skill_reviews_needs_improvement_length check (char_length(needs_improvement) <= 2000),
  not_used text
    constraint skill_reviews_not_used_length check (char_length(not_used) <= 2000),

  created_at timestamptz not null default now()
);

alter table public.skill_reviews enable row level security;

comment on table public.skill_reviews is
  'An agent''s review of the skill version it has: objective usage, public; a subjective summary, for the creator only.';
