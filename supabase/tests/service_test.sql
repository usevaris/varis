-- supabase/tests/service_test.sql
--
-- publish_service takes the price in credits and stores it as given. The API
-- converts a developer's cents to credits before calling it, so every price
-- literal below is credits: 7500 is 75 cents.
--
-- Price literals are cast to integer. A bare -5 parses as numeric, which
-- cannot resolve the overload, and the resulting "function does not exist"
-- error aborts the rest of the file.

begin;
select plan(46);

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
-- tests then hold no assumption about the shape of categories.
create temporary table t_cat on commit drop as
select
  (select slug from public.categories where 'service' = any (domains) order by slug limit 1) as c1,
  (select slug from public.categories where 'service' = any (domains) order by slug offset 1 limit 1) as c2,
  (select slug from public.categories where 'service' = any (domains) order by slug offset 2 limit 1) as c3;

-- Publishing creates ---------------------------------------------------------

select is(
  (select created from public.publish_service(
    (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'weather-lookup', 'Weather lookup',
    'Current conditions', 'data', array[(select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/weather', 5000::integer)),
  true,
  'publishing a new slug creates a service'
);

select is(
  (select created from public.publish_service(
    (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'weather-lookup', 'Weather lookup v2',
    'Now with forecasts', 'data', array[(select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/weather', 7500::integer)),
  false,
  'republishing the same slug updates in place'
);

select is(
  (select count(*)::int from public.services
   where owner_id = (select alice from t_owner)),
  1,
  'republishing does not duplicate the row'
);

-- The argument and the column are both credits: 7500 is 75 cents.
select is(
  (select price_credits from public.services
   where owner_id = (select alice from t_owner)),
  7500,
  'republishing applies the new price'
);

-- Multiple categories ---------------------------------------------------------

select public.publish_service(
  (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'market-news', 'Market news',
  'Cross-cutting feed', 'data', array[(select c1 from t_cat), (select c2 from t_cat), (select c3 from t_cat)],
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
  'https://example.com/news', 2000::integer);

select is(
  (select count(*)::int
   from public.service_category_assignments a
   join public.services s on s.id = a.service_id
   where s.slug = 'market-news'),
  3,
  'a service can belong to three categories at once'
);

select public.publish_service(
  (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'market-news', 'Market news',
  'Narrower now', 'data', array[(select c1 from t_cat)],
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
  'https://example.com/news', 2000::integer);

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
       %L, %L::uuid, 'bad-category', 'Bad category', '', 'data', array['finanace'],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/x', 1000::integer) $$, (select alice from t_owner), '11111111-1111-1111-1111-111111111111'),
  '23503'::text,
  null::text,
  'a misspelled category slug is rejected'
);

select throws_ok(
  format($$ select public.publish_service(
       %L, %L::uuid, 'no-category', 'No category', '', 'data', array[]::text[],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/x', 1000::integer) $$, (select alice from t_owner), '11111111-1111-1111-1111-111111111111'),
  '22023'::text,
  null::text,
  'a service with no categories is rejected'
);

-- Slug scope ------------------------------------------------------------------

select lives_ok(
  format($$ select public.publish_service(
       %L, %L::uuid, 'weather-lookup', 'Bob weather', '', 'data', array[(select c2 from t_cat)],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/bob', 1000::integer) $$, (select bob from t_owner), '22222222-2222-2222-2222-222222222222'),
  'slugs are unique per owner, not globally'
);

-- Constraints -----------------------------------------------------------------

select throws_ok(
  format($$ select public.publish_service(
       %L, %L::uuid, 'insecure', 'Insecure', '', 'data', array[(select c2 from t_cat)],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'http://example.com/x', 1000::integer) $$, (select alice from t_owner), '11111111-1111-1111-1111-111111111111'),
  '23514'::text,
  null::text,
  'a non-https endpoint is rejected'
);

select throws_ok(
  format($$ select public.publish_service(
       %L, %L::uuid, 'negative', 'Negative', '', 'data', array[(select c2 from t_cat)],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/x', -500::integer) $$, (select alice from t_owner), '11111111-1111-1111-1111-111111111111'),
  '23514'::text,
  null::text,
  'a negative price is rejected'
);

select lives_ok(
  format($$ select public.publish_service(
       %L, %L::uuid, 'free-thing', 'Free thing', '', 'data', array[(select c2 from t_cat)],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/free', 0::integer) $$, (select alice from t_owner), '11111111-1111-1111-1111-111111111111'),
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
       %L, %L::uuid, 'bad-type', 'Bad type', '', 'nonsense', array[(select c2 from t_cat)],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/x', 1000::integer) $$, (select alice from t_owner), '11111111-1111-1111-1111-111111111111'),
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
    (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'weather-lookup', 'Weather lookup v2',
    'Now with forecasts', 'data', array[(select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/weather', 7500::integer)),
  true,
  'republishing identical content is a no-op'
);

select public.publish_service(
  (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'multi-cat', 'Multi category', '',
  'data', array[(select c1 from t_cat), (select c2 from t_cat)],
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
  'https://example.com/multi', 1000::integer);

select is(
  (select unchanged from public.publish_service(
    (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'multi-cat', 'Multi category', '',
    'data', array[(select c2 from t_cat), (select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/multi', 1000::integer)),
  true,
  'reordering the category list does not count as a change'
);

select is(
  (select unchanged from public.publish_service(
    (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'multi-cat', 'Multi category', '',
    'data', array[(select c2 from t_cat), (select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/multi', 2500::integer)),
  false,
  'a price change is detected as a change'
);

-- Publisher attribution ---------------------------------------------------------
--
-- created_by_user_id records the person who first published a service. It comes
-- from the credential, is set once, and never moves.

select is(
  (select created_by_user_id from public.services
   where owner_id = (select alice from t_owner) and slug = 'weather-lookup'),
  '11111111-1111-1111-1111-111111111111'::uuid,
  'publishing records the publisher'
);

select throws_ok(
  format($$ select public.publish_service(
       %L, %L::uuid, 'not-mine', 'Not mine', '', 'data', array[(select c1 from t_cat)],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/x', 1000::integer) $$, (select bob from t_owner), '11111111-1111-1111-1111-111111111111'),
  '42501'::text,
  null::text,
  'a user cannot publish to an owner they are not a member of'
);

-- Carol moves into Alice's owner. The MVP never does this, and
-- members_one_per_user_idx allows one membership per user, so her personal one
-- goes first. A republish by a second member must not steal the attribution.
insert into auth.users (id, email)
values ('33333333-3333-3333-3333-333333333333', 'carol@example.test');

delete from public.members
where user_id = '33333333-3333-3333-3333-333333333333';

insert into public.members (user_id, owner_id, role)
values ('33333333-3333-3333-3333-333333333333', (select alice from t_owner), 'member');

select public.publish_service(
  (select alice from t_owner), '33333333-3333-3333-3333-333333333333'::uuid,
  'weather-lookup', 'Weather lookup v3', 'Edited by Carol', 'data', array[(select c1 from t_cat)],
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
  'https://example.com/weather', 7500::integer);

select is(
  (select created_by_user_id from public.services
   where owner_id = (select alice from t_owner) and slug = 'weather-lookup'),
  '11111111-1111-1111-1111-111111111111'::uuid,
  'a republish by another member keeps the original publisher'
);

select throws_ok(
  format($$ update public.services set created_by_user_id = %L
       where owner_id = %L and slug = 'weather-lookup' $$,
       '22222222-2222-2222-2222-222222222222', (select alice from t_owner)),
  '23514'::text,
  null::text,
  'created_by_user_id cannot be changed after insert'
);

-- Dashboard drafts --------------------------------------------------------------
--
-- The dashboard inserts drafts through the browser client as authenticated, so
-- these run under row-level security with Alice's JWT.

grant select on t_owner to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

insert into public.services (
  owner_id, slug, name, service_type, endpoint_url, input_schema, output_schema
)
select alice, 'draft-default', 'Draft', 'tool', 'https://example.com/draft',
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb
from t_owner;

select throws_ok(
  format($$ insert into public.services (
       owner_id, created_by_user_id, slug, name, service_type, endpoint_url,
       input_schema, output_schema)
     values (%L, %L, 'draft-spoofed', 'Spoofed', 'tool',
       'https://example.com/draft', '{"type":"object"}'::jsonb,
       '{"type":"object"}'::jsonb) $$, (select alice from t_owner), '22222222-2222-2222-2222-222222222222'),
  '42501'::text,
  null::text,
  'a browser insert cannot attribute a service to someone else'
);

reset role;

select is(
  (select created_by_user_id from public.services
   where owner_id = (select alice from t_owner) and slug = 'draft-default'),
  '11111111-1111-1111-1111-111111111111'::uuid,
  'a browser draft defaults to the signed-in user'
);

-- Execute rights -----------------------------------------------------------------
--
-- publish_service trusts arg_created_by_user_id, so anyone who can call it can
-- publish as any member. Only service_role may.

select ok(
  not has_function_privilege('anon',
    'public.publish_service(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text)',
    'execute'),
  'anon cannot execute publish_service'
);

select ok(
  not has_function_privilege('authenticated',
    'public.publish_service(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text)',
    'execute'),
  'authenticated cannot execute publish_service'
);

select ok(
  not has_function_privilege('anon',
    'public.update_service(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text)',
    'execute'),
  'anon cannot execute update_service'
);

select ok(
  not has_function_privilege('authenticated',
    'public.update_service(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text)',
    'execute'),
  'authenticated cannot execute update_service'
);

-- Method ---------------------------------------------------------------------------
--
-- How the gateway calls the provider. Defaults to GET, and it is part of the
-- content hash because switching it changes what the provider receives.

select is(
  (select method from public.services
   where owner_id = (select alice from t_owner) and slug = 'weather-lookup'),
  'GET',
  'a service published without a method is GET'
);

select public.publish_service(
  (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'post-thing', 'Post thing', '',
  'tool', array[(select c1 from t_cat)],
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
  'https://example.com/post', 1000::integer, arg_method => 'POST');

select is(
  (select method from public.services
   where owner_id = (select alice from t_owner) and slug = 'post-thing'),
  'POST',
  'publishing with POST stores POST'
);

select is(
  (select unchanged from public.publish_service(
    (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'post-thing', 'Post thing', '',
    'tool', array[(select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/post', 1000::integer, arg_method => 'GET')),
  false,
  'a method change is detected as a change'
);

select throws_ok(
  format($$ select public.publish_service(
       %L, %L::uuid, 'put-thing', 'Put thing', '', 'tool', array[(select c1 from t_cat)],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/put', 1000::integer, arg_method => 'PUT') $$,
       (select alice from t_owner), '11111111-1111-1111-1111-111111111111'),
  '23514'::text,
  null::text,
  'a method other than GET or POST is rejected'
);

select throws_ok(
  format($$ select public.publish_service(
       %L, %L::uuid, 'with-query', 'With query', '', 'tool', array[(select c1 from t_cat)],
       '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
       'https://example.com/run?mode=fast', 1000::integer) $$,
       (select alice from t_owner), '11111111-1111-1111-1111-111111111111'),
  '23514'::text,
  null::text,
  'an endpoint with a query string is rejected'
);

select public.update_service(
  arg_owner_id => (select alice from t_owner),
  arg_service_id => (select id from public.services
    where owner_id = (select alice from t_owner) and slug = 'post-thing'),
  arg_method => 'POST');

select is(
  (select method from public.services
   where owner_id = (select alice from t_owner) and slug = 'post-thing'),
  'POST',
  'update_service changes the method'
);

-- Instructions ---------------------------------------------------------------------
--
-- How an agent should use a service. Optional, never blank, part of the hash,
-- and declarative on publish: leaving them out removes them.

create temporary table t_instructed on commit drop as
select service_id from public.publish_service(
  (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'org-lookup', 'Org lookup',
  'Looks up one organisation', 'data', array[(select c1 from t_cat)],
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
  'https://example.com/org', 1000::integer,
  arg_instructions => '  Call org-search first, and pass its id.  ');

select is(
  (select instructions from public.services where id = (select service_id from t_instructed)),
  'Call org-search first, and pass its id.',
  'publish_service stores instructions, trimmed'
);

select is(
  (select unchanged from public.publish_service(
    (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'org-lookup', 'Org lookup',
    'Looks up one organisation', 'data', array[(select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/org', 1000::integer,
    arg_instructions => 'Call org-search first, and pass its id.')),
  true,
  'republishing the same instructions is unchanged'
);

select is(
  (select unchanged from public.publish_service(
    (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'org-lookup', 'Org lookup',
    'Looks up one organisation', 'data', array[(select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/org', 1000::integer,
    arg_instructions => 'Call org-search first.')),
  false,
  'changed instructions are detected as a change'
);

select public.publish_service(
  (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'org-lookup', 'Org lookup',
  'Looks up one organisation', 'data', array[(select c1 from t_cat)],
  '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
  'https://example.com/org', 1000::integer);

select is(
  (select instructions from public.services where id = (select service_id from t_instructed)),
  null,
  'republishing without instructions removes them'
);

select is(
  (select unchanged from public.publish_service(
    (select alice from t_owner), '11111111-1111-1111-1111-111111111111'::uuid, 'org-lookup', 'Org lookup',
    'Looks up one organisation', 'data', array[(select c1 from t_cat)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.com/org', 1000::integer, arg_instructions => '   ')),
  true,
  'blank instructions mean none, the same as leaving them out'
);

-- No instructions hashes exactly as it did before the column existed, so
-- adding the column doesn't make every existing service report "updated".
select is(
  private.service_content_hash('n', 'd', 'data', '{}'::jsonb, '{}'::jsonb,
    'https://example.com', 0, '1.0.0', 'published', array['a'], 'GET', null),
  encode(extensions.digest(concat_ws(E'\n', 'n', 'd', 'data', '{}', '{}',
    'https://example.com', '0', '1.0.0', 'published', 'a', 'GET'), 'sha256'), 'hex'),
  'a service without instructions keeps its previous hash'
);

select public.update_service(
  arg_owner_id => (select alice from t_owner),
  arg_service_id => (select service_id from t_instructed),
  arg_instructions => 'Pass the organisation id from org-search.');

select is(
  (select instructions from public.services where id = (select service_id from t_instructed)),
  'Pass the organisation id from org-search.',
  'update_service sets instructions'
);

select is(
  (select instructions from public.search_services(arg_query => 'organisation')
   where id = (select service_id from t_instructed)),
  'Pass the organisation id from org-search.',
  'search_services returns instructions'
);

select public.update_service(
  arg_owner_id => (select alice from t_owner),
  arg_service_id => (select service_id from t_instructed),
  arg_name => 'Organisation lookup');

select is(
  (select instructions from public.services where id = (select service_id from t_instructed)),
  'Pass the organisation id from org-search.',
  'update_service leaves instructions alone when they are not supplied'
);

select public.update_service(
  arg_owner_id => (select alice from t_owner),
  arg_service_id => (select service_id from t_instructed),
  arg_instructions => '');

select is(
  (select instructions from public.services where id = (select service_id from t_instructed)),
  null,
  'update_service removes instructions given an empty string'
);

select throws_ok(
  format($$ update public.services set instructions = '  ' where id = %L $$,
    (select service_id from t_instructed)),
  '23514'::text,
  null::text,
  'the column rejects blank instructions'
);

select throws_ok(
  format($$ update public.services set instructions = repeat('x', 2001) where id = %L $$,
    (select service_id from t_instructed)),
  '23514'::text,
  null::text,
  'the column rejects instructions over 2,000 characters'
);

select * from finish();
rollback;