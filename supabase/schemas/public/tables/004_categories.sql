-- categories: a closed, fixed list, shared by services and skills.
--
-- Categories are an authorization primitive, not a browsing aid. The consent
-- screen scopes agents to permitted categories, so if providers could invent
-- their own, a consent screen granting 'data' would become meaningless the
-- moment a provider self-labeled as 'data'. Providers would be writing their
-- own permissions.
--
-- One table for both products, with domains saying which each category is
-- for. Most are for both: a skill and a service can both be about finance.
-- Some fit only one: 'weather' or 'embeddings' describe a data feed or a
-- computation, which a skill can't be, and 'refactoring' describes a way of
-- working, which a service isn't. Two separate tables would mean keeping two
-- lists in step for every shared word. private.check_category_domain stops a
-- service or a skill taking a category outside its domain.
--
-- A table rather than an enum: enums are a known weak spot in schema diffing,
-- values cannot be removed, and the consent screen needs a display label and a
-- description to render anyway.
--
-- The slug is the key. No var_ prefix, because these are a fixed vocabulary
-- rather than generated entities, and 'data' reads better than
-- 'var_catg_X9mK2p...' everywhere it appears.
--
-- The rows themselves live in hand-written migrations, because schema diff
-- never captures insert, update, or delete.
--
-- The service categories' source of truth is ServiceCategory in the SDK,
-- mirrored in openapi.yaml in usevaris/docs. varis build type-checks every
-- service's categories against that list, so a service slug missing here
-- would build cleanly and then fail at publish. Add to both together.
-- Skill-only categories are Varis's alone: a skill's listing.json is checked
-- here, at publish.
--
-- Slugs are lowercase words and digits joined by single hyphens, the same
-- shape as service slugs: 'audio-processing', 'k12', 'ai'.
create table public.categories (
  slug text primary key
    constraint categories_slug_format
      check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 32),
  label text not null,
  -- Optional. The SDK's list carries slugs only, and nothing reads this yet.
  -- The agent consent screen may show it; fill it in before that ships.
  description text,
  sort_order integer not null default 0,

  -- What the category may describe: 'service', 'skill', or both. Never
  -- empty, so no category is unusable.
  domains text[] not null default '{service}'
    constraint categories_domains_valid
      check (cardinality(domains) >= 1 and domains <@ array['service', 'skill']::text[])
);

comment on table public.categories is
  'Closed list shared by services and skills; domains says which each is for. Consent screens scope agents against these.';

comment on column public.categories.domains is
  'Which products may use the category: service, skill, or both.';
