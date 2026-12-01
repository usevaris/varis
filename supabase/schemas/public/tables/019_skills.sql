-- skills: one row per skill an owner publishes.
--
-- A skill is a folder holding a SKILL.md, and its identity is the owner plus
-- the frontmatter `name`, which must match the folder's name. Its content
-- lives in skill_versions; this row holds what search reads, the listing,
-- where it's published from, and whether it's deprecated.
--
-- SEARCH. description is the latest approved version's, from its
-- frontmatter, so search reads this table alone. search_vector indexes the
-- name and description the way services do.
--
-- LISTING. Price and categories come from SKILL.md's metadata and change
-- without a new version. New installs pay price_credits at once. Updates
-- pay it only once it has stood for 30 days; until then they pay
-- settled_price_credits, the last price that did (spec, "Price changes").
-- Categories are in skill_category_assignments.
--
-- SOURCE (L3, L4). A skill is published from one GitHub repository
-- (github_repository_id set) or from the dashboard (null). While a
-- repository is linked, only it updates the skill: a second repository with
-- the same name fails (N4), and an upload is rejected. An uploaded skill
-- moves to a repository only with the owner's approval
-- (skill_link_requests). Moving is an update, never a new skill, so installs
-- stay. The repository's name and installation are on its pushes, in
-- github_deliveries.
--
-- DEPRECATION. A skill that leaves its repository is deprecated: hidden from
-- search, no new installs, existing installs still delivered. When another
-- skill replaces it, by a rename or a re-add with mostly the same files,
-- successor_skill_id points to it, and installs move there for free.
--
-- Written only through the functions in public/helpers/skills.sql. Members
-- read their owner's rows.
create table public.skills (
  id text primary key default private.generate_id('skll')
    constraint skills_id_format check (id ~ '^var_skll_[0-9A-Za-z]{14}$'),

  owner_id text not null references public.owners (id) on delete cascade,

  -- The frontmatter name, which matches the folder: the Agent Skills spec's
  -- format, 1 to 64 lowercase letters, digits, and single hyphens.
  name text not null
    constraint skills_name_format
      check (name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(name) <= 64),

  -- The member whose push or upload first published it.
  created_by_user_id uuid not null references public.users (id),

  -- From the latest approved version's frontmatter: what agents search.
  description text not null
    constraint skills_description_length check (char_length(description) between 1 and 1024),

  -- Full-text search over name and description, maintained by Postgres, as
  -- on services: a hit in the name ranks above one in the description.
  -- `english` is baked in because a generated column must be immutable.
  search_vector tsvector generated always as (
    setweight(to_tsvector('english', coalesce(name, '')), 'A')
    || setweight(to_tsvector('english', coalesce(description, '')), 'B')
  ) stored,

  -- The install price, in credits: 0 is free.
  price_credits integer not null default 0
    constraint skills_price_non_negative check (price_credits >= 0),
  -- The price updates pay while a change is under 30 days old.
  settled_price_credits integer not null default 0
    constraint skills_settled_price_non_negative check (settled_price_credits >= 0),
  -- When price_credits last changed. Null until it first does: a skill's
  -- first price applies to updates at once (Q14).
  price_changed_at timestamptz,

  -- The linked repository, or null when the dashboard manages the skill.
  github_repository_id bigint,
  -- The skill's folder inside the repository; '' for the repository's root.
  source_path text,
  -- The folder's Git tree SHA when it last published. A push where it's
  -- unchanged skips the skill without reading a file.
  last_tree_sha text
    constraint skills_last_tree_sha_format
      check (last_tree_sha ~ '^([0-9a-f]{40}|[0-9a-f]{64})$'),

  deprecated_at timestamptz,
  successor_skill_id text references public.skills (id),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint skills_owner_name_unique unique (owner_id, name),

  constraint skills_source_shape check (
    github_repository_id is not null
    or (source_path is null and last_tree_sha is null)
  ),

  constraint skills_successor_shape check (
    successor_skill_id is null
    or (deprecated_at is not null and successor_skill_id <> id)
  )
);

create index skills_github_repository_id_idx
  on public.skills (github_repository_id)
  where github_repository_id is not null;

-- Skills are written on publish and read on every search.
create index skills_search_vector_idx
  on public.skills using gin (search_vector);

create index skills_created_by_user_id_idx
  on public.skills (created_by_user_id);

create index skills_successor_skill_id_idx
  on public.skills (successor_skill_id);

comment on column public.skills.search_vector is
  'Generated from name (weight A) and description (weight B). Never written directly.';

comment on table public.skills is
  'Skills: owner plus name. The listing, where each is published from, deprecation, and successors. Content is in skill_versions.';
