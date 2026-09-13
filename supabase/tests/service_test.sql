begin;
select plan(18);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.test');

-- Delete this block if handle_new_user already creates owners and members.
insert into public.owners (id, name) values
  ('own_alice', 'Alice workspace'), ('own_bob', 'Bob workspace');

insert into public.members (owner_id, user_id) values
  ('own_alice', '11111111-1111-1111-1111-111111111111'),
  ('own_bob',   '22222222-2222-2222-2222-222222222222');

-- These tests need at least three seeded categories.
insert into public.service_categories (slug, name) values
  ('finance', 'Finance'), ('media', 'Media'), ('politics', 'Politics')
on conflict do nothing;

-- Publishing creates ---------------------------------------------------------

select is(
  (select created from public.publish_service(
    'own_alice', 'weather-lookup', 'Weather lookup', 'Current conditions',
    'data',
    array['finance'],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/weather', 50)),
  true,
  'publishing a new slug creates a service'
);

-- Republishing updates in place ----------------------------------------------

select is(
  (select created from public.publish_service(
    'own_alice', 'weather-lookup', 'Weather lookup v2', 'Now with forecasts',
    'data',
    array['finance'],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/weather', 75)),
  false,
  'republishing the same slug updates in place'
);

select is(
  (select count(*)::int from public.services where owner_id = 'own_alice'),
  1,
  'republishing does not duplicate the row'
);

select is(
  (select price_credits from public.services where owner_id = 'own_alice'),
  75,
  'republishing applies the new price'
);

-- Multiple categories ---------------------------------------------------------

select public.publish_service(
  'own_alice', 'market-news', 'Market news', 'Cross-cutting feed',
  'data',
  array['finance', 'media', 'politics'],
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
  'https://example.com/news', 20);

select is(
  (select count(*)::int
   from public.service_category_assignments a
   join public.services s on s.id = a.service_id
   where s.slug = 'market-news'),
  3,
  'a service can belong to three categories at once'
);

-- Republishing with a shorter list removes the dropped categories.
select public.publish_service(
  'own_alice', 'market-news', 'Market news', 'Narrower now',
  'data',
  array['finance'],
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
  'https://example.com/news', 20);

select is(
  (select count(*)::int
   from public.service_category_assignments a
   join public.services s on s.id = a.service_id
   where s.slug = 'market-news'),
  1,
  'republishing with fewer categories removes the dropped ones'
);

-- An invalid slug is rejected by the foreign key, not silently stored.
select throws_ok(
  $$ select public.publish_service(
       'own_alice', 'bad-category', 'Bad category', '',
       'data',
       array['finanace'],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/x', 10) $$,
  '23503',
  null,
  'a misspelled category slug is rejected'
);

select throws_ok(
  $$ select public.publish_service(
       'own_alice', 'no-category', 'No category', '',
       'data',
       array[]::text[],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/x', 10) $$,
  '22023',
  null,
  'a service with no categories is rejected'
);

-- Slug scope ------------------------------------------------------------------

select lives_ok(
  $$ select public.publish_service(
       'own_bob', 'weather-lookup', 'Bob weather', '',
       'data',
       array['media'],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/bob', 10) $$,
  'slugs are unique per owner, not globally'
);

-- Constraints -----------------------------------------------------------------

select throws_ok(
  $$ select public.publish_service(
       'own_alice', 'insecure', 'Insecure', '',
       'data',
       array['media'],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'http://example.com/x', 10) $$,
  '23514',
  null,
  'a non-https endpoint is rejected'
);

select throws_ok(
  $$ select public.publish_service(
       'own_alice', 'negative', 'Negative', '',
       'data',
       array['media'],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/x', -5) $$,
  '23514',
  null,
  'a negative price is rejected'
);

select lives_ok(
  $$ select public.publish_service(
       'own_alice', 'free-thing', 'Free thing', '',
       'data',
       array['media'],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/free', 0) $$,
  'a zero-credit service is allowed'
);

-- Content hashing and no-op republish ------------------------------------------

-- Republishing identical content writes nothing.
select is(
  (select unchanged from public.publish_service(
    'own_alice', 'weather-lookup', 'Weather lookup v2', 'Now with forecasts',
    'data',
    array['finance'],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/weather', 75)),
  true,
  'republishing identical content is a no-op'
);

-- A no-op leaves updated_at alone.
select ok(
  (select updated_at = published_at from public.services
   where owner_id = 'own_alice' and slug = 'weather-lookup'),
  'a no-op republish does not move updated_at'
);

-- Reordering the category list is not a change.
select public.publish_service(
  'own_alice', 'multi-cat', 'Multi category', '',
  'data',
  array['finance', 'media'],
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
  'https://example.com/multi', 10);

select is(
  (select unchanged from public.publish_service(
    'own_alice', 'multi-cat', 'Multi category', '',
    'data',
    array['media', 'finance'],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/multi', 10)),
  true,
  'reordering the category list does not count as a change'
);

-- A real change is detected.
select is(
  (select unchanged from public.publish_service(
    'own_alice', 'multi-cat', 'Multi category', '',
    'data',
    array['media', 'finance'],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/multi', 25)),
  false,
  'a price change is detected as a change'
);

-- Service type -----------------------------------------------------------------

select is(
  (select service_type from public.services
   where owner_id = 'own_alice' and slug = 'weather-lookup'),
  'data',
  'the service type is stored as a first-class column'
);

select throws_ok(
  $$ select public.publish_service(
       'own_alice', 'bad-type', 'Bad type', '',
       'nonsense',
       array['media'],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/x', 10) $$,
  '23514',
  null,
  'an unknown service type is rejected'
);

select * from finish();
rollback;