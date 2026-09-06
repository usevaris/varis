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
-- The rows themselves live in a hand-written migration, because schema diff
-- never captures insert, update, or delete.
create table service_categories (
  slug text primary key constraint service_categories_slug_format check (slug ~ '^[a-z][a-z_]{2,23}$'),
  label text not null,
  description text not null,
  sort_order integer not null default 0
);

comment on table service_categories is 'Closed list. Services select one. Consent screens scope agents against these.';