-- Hand-written. Do not generate this with the declarative sync.
--
-- Phase 3 of the skills sprint: service_categories becomes categories, shared
-- by services and skills, with a domains column saying which each category is
-- for. A rename and data, neither of which the sync can express: it would
-- read the rename as dropping service_categories and creating categories,
-- losing every row and every foreign key pointing at it.
--
-- To add it, before the next sync:
--   supabase migration new rename_service_categories
-- paste this body into the generated file, and apply it. Then sync: it adds
-- private.check_category_domain and its trigger, and the comments, and should
-- find nothing else to change.
--
-- Foreign keys follow the rename by themselves: agent_categories and
-- service_category_assignments point at the table, not its name.

-- 1. The rename, with every name that carried the old one.
alter table public.service_categories rename to categories;
alter table public.categories
  rename constraint service_categories_slug_format to categories_slug_format;
alter index public.service_categories_pkey rename to categories_pkey;
alter policy service_categories_select on public.categories rename to categories_select;

-- 2. domains. Every existing category starts as a service category.
alter table public.categories
  add column domains text[] not null default '{service}'
    constraint categories_domains_valid
      check (cardinality(domains) >= 1 and domains <@ array['service', 'skill']::text[]);

-- 3. Every category is for skills too, except these, which describe a data
--    feed or a computation a skill can't be.
update public.categories
set domains = '{service,skill}'
where slug <> all (array[
  'census', 'commodities', 'datasets', 'embeddings', 'forex', 'geolocation',
  'open-data', 'public-records', 'sanctions', 'stocks', 'time-series',
  'vector-search', 'weather', 'sms', 'ocr', 'text-to-speech', 'transcription',
  'speech', 'image-generation', 'image-processing', 'audio-processing',
  'video-processing', 'file-conversion', 'computer-vision', 'medical-imaging',
  'identity-verification', 'kyc', 'fraud-detection', 'notifications', 'llm'
]);

-- 4. Skill-only categories: ways of working, which a service isn't. Each
--    slots into the alphabetical order, halfway after the category before it.
insert into public.categories (slug, label, sort_order, domains)
select v.slug, v.label,
  coalesce((select max(c.sort_order) from public.categories as c where c.slug < v.slug), 0) + 5,
  '{skill}'
from (values
  ('debugging', 'Debugging'),
  ('documentation', 'Documentation'),
  ('git', 'Git'),
  ('presentations', 'Presentations'),
  ('refactoring', 'Refactoring'),
  ('spreadsheets', 'Spreadsheets')
) as v (slug, label);
