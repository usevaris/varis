-- Hand-written. Do not generate this with db diff.
--
-- Schema diff never captures insert, update, or delete, so reference data has
-- to be written by hand. This cannot live in seed.sql either, because seed
-- files do not run on db push and these rows are needed in production.
--
-- To create this file properly:
--
--   supabase migration new seed_service_categories
--
-- then paste the body below into the generated file and delete this one. The
-- CLI names it with a real timestamp, which is what orders it correctly.
--
-- Changing this list later: adding a category is a new migration. Removing one
-- is not, because services reference it and consent screens were scoped against
-- it. Get the list close to right now.

insert into service_categories (slug, label, description, sort_order) values
  ('data',          'Data',          'Lookups, records, datasets, and reference information.',   10),
  ('search',        'Search',        'Web, document, and corpus retrieval.',                     20),
  ('compute',       'Compute',       'Transforms, conversions, extraction, and generation.',     30),
  ('media',         'Media',         'Image, audio, video, and document processing.',            40),
  ('communication', 'Communication', 'Email, messaging, notifications, and delivery.',           50),
  ('finance',       'Finance',       'Market data, pricing, accounting, and financial records.', 60),
  ('developer',     'Developer',     'Code, infrastructure, testing, and developer tooling.',    70)
on conflict (slug) do nothing;