-- service_categories: a closed, fixed list.
--
-- Categories are an authorization primitive, not a browsing aid. The consent
-- screen scopes agents to permitted categories, so if providers could invent
-- their own, a consent screen granting 'data' would become meaningless the
-- moment a provider self-labeled as 'data'. Providers would be writing their
-- own permissions.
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
-- The list's source of truth is ServiceCategory in the SDK, mirrored in
-- openapi.yaml in usevaris/docs. varis build type-checks every service's
-- categories against that list, so a slug missing here would build cleanly
-- and then fail at publish. Add to both together.
--
-- Slugs are lowercase words and digits joined by single hyphens, the same
-- shape as service slugs: 'audio-processing', 'k12', 'ai'.
create table service_categories (
  slug text primary key
    constraint service_categories_slug_format
      check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 32),
  label text not null,
  -- Optional. The SDK's list carries slugs only, and nothing reads this yet.
  -- The agent consent screen may show it; fill it in before that ships.
  description text,
  sort_order integer not null default 0
);

comment on table service_categories is 'Closed list. Services select one. Consent screens scope agents against these.';