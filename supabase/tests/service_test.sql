-- supabase/tests/service_test.sql
--
-- publish_service takes the price in US CENTS and stores credits, at 100
-- credits per cent. Every assertion against services.price_credits is
-- therefore the argument times 100. Mixing the two units up is the easiest
-- mistake to make in this file.
--
-- Price literals are cast to integer. A bare -5 parses as numeric, which
-- cannot resolve the overload, and the resulting "function does not exist"
-- error aborts the rest of the file.

begin;
select plan(18);

-- Owners and members come from handle_new_user, so the tests exercise the real
-- signup path. Owner ids are generated and format-constrained, so they cannot
-- be hardcoded.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.test');

create temporary table t_owner on commit drop as
select
  (select owner_id from public.members
   where user_id = '11111111-1111-1111-1111-111111111111') as alice,
  (select owner_id from public.members
   where user_id = '22222222-2222-2222-2222-222222222222') as bob;

-- Fail loudly here rather than 18 times below.
select isnt((select alice from t_owner), null, 'handle_new_user created an owner for alice');

-- Read the slugs the seed already has rather than inserting new ones. The
-- tests then hold no assumption about the shape of service_categories.
create temporary table t_cat on commit drop as
select
  (select slug from public.service_categories order by slug limit 1) as c1,
  (select slug from public.service_categories order by slug offset 1 limit 1) as c2,
  (select slug from public.service_categories order by slug offset 2 limit 1) as c3;

-- Publishing creates ---------------------------------------------------------

select is(
  (select created from public.publish_service(
    (select alice from t_owner), 'weather-lookup', 'Weather lookup',
    'Current conditions', 'data', array[(select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/weather', 50::integer)),
  true,
  'publishing a new slug creates a service'
);

select is(
  (select created from public.publish_service(
    (select alice from t_owner), 'weather-lookup', 'Weather lookup v2',
    'Now with forecasts', 'data', array[(select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/weather', 75::integer)),
  false,
  'republishing the same slug updates in place'
);

select is(
  (select count(*)::int from public.services
   where owner_id = (select alice from t_owner)),
  1,
  'republishing does not duplicate the row'
);

-- 75 cents is 7500 credits. The argument is cents; the column is credits.
select is(
  (select price_credits from public.services
   where owner_id = (select alice from t_owner)),
  7500,
  'republishing applies the new price, converted to credits'
);

-- Multiple categories ---------------------------------------------------------

select public.publish_service(
  (select alice from t_owner), 'market-news', 'Market news',
  'Cross-cutting feed', 'data', array[(select c1 from t_cat), (select c2 from t_cat), (select c3 from t_cat)],
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
  'https://example.com/news', 20::integer);

select is(
  (select count(*)::int
   from public.service_category_assignments a
   join public.services s on s.id = a.service_id
   where s.slug = 'market-news'),
  3,
  'a service can belong to three categories at once'
);

select public.publish_service(
  (select alice from t_owner), 'market-news', 'Market news',
  'Narrower now', 'data', array[(select c1 from t_cat)],
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
  'https://example.com/news', 20::integer);

select is(
  (select count(*)::int
   from public.service_category_assignments a
   join public.services s on s.id = a.service_id
   where s.slug = 'market-news'),
  1,
  'republishing with fewer categories removes the dropped ones'
);

select throws_ok(
  format($$ select public.publish_service(
       %L, 'bad-category', 'Bad category', '', 'data', array['finanace'],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/x', 10::integer) $$, (select alice from t_owner)),
  '23503'::text,
  null::text,
  'a misspelled category slug is rejected'
);

select throws_ok(
  format($$ select public.publish_service(
       %L, 'no-category', 'No category', '', 'data', array[]::text[],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/x', 10::integer) $$, (select alice from t_owner)),
  '22023'::text,
  null::text,
  'a service with no categories is rejected'
);

-- Slug scope ------------------------------------------------------------------

select lives_ok(
  format($$ select public.publish_service(
       %L, 'weather-lookup', 'Bob weather', '', 'data', array[(select c2 from t_cat)],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/bob', 10::integer) $$, (select bob from t_owner)),
  'slugs are unique per owner, not globally'
);

-- Constraints -----------------------------------------------------------------

select throws_ok(
  format($$ select public.publish_service(
       %L, 'insecure', 'Insecure', '', 'data', array[(select c2 from t_cat)],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'http://example.com/x', 10::integer) $$, (select alice from t_owner)),
  '23514'::text,
  null::text,
  'a non-https endpoint is rejected'
);

select throws_ok(
  format($$ select public.publish_service(
       %L, 'negative', 'Negative', '', 'data', array[(select c2 from t_cat)],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/x', -5::integer) $$, (select alice from t_owner)),
  '23514'::text,
  null::text,
  'a negative price is rejected'
);

select lives_ok(
  format($$ select public.publish_service(
       %L, 'free-thing', 'Free thing', '', 'data', array[(select c2 from t_cat)],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/free', 0::integer) $$, (select alice from t_owner)),
  'a zero-credit service is allowed'
);

-- Service type -----------------------------------------------------------------

select is(
  (select service_type from public.services
   where owner_id = (select alice from t_owner) and slug = 'weather-lookup'),
  'data',
  'the service type is stored as a first-class column'
);

select throws_ok(
  format($$ select public.publish_service(
       %L, 'bad-type', 'Bad type', '', 'nonsense', array[(select c2 from t_cat)],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/x', 10::integer) $$, (select alice from t_owner)),
  '23514'::text,
  null::text,
  'an unknown service type is rejected'
);

-- Content hashing and no-op republish -------------------------------------------
--
-- This is what makes `varis publish` safe to run on every deploy: an unchanged
-- definition writes nothing and leaves updated_at where it was.

select is(
  (select unchanged from public.publish_service(
    (select alice from t_owner), 'weather-lookup', 'Weather lookup v2',
    'Now with forecasts', 'data', array[(select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/weather', 75::integer)),
  true,
  'republishing identical content is a no-op'
);

select public.publish_service(
  (select alice from t_owner), 'multi-cat', 'Multi category', '',
  'data', array[(select c1 from t_cat), (select c2 from t_cat)],
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
  'https://example.com/multi', 10::integer);

select is(
  (select unchanged from public.publish_service(
    (select alice from t_owner), 'multi-cat', 'Multi category', '',
    'data', array[(select c2 from t_cat), (select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/multi', 10::integer)),
  true,
  'reordering the category list does not count as a change'
);

select is(
  (select unchanged from public.publish_service(
    (select alice from t_owner), 'multi-cat', 'Multi category', '',
    'data', array[(select c2 from t_cat), (select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/multi', 25::integer)),
  false,
  'a price change is detected as a change'
);

select * from finish();
rollback;