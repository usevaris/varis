-- supabase/tests/category_test.sql
--
-- categories, shared by services and skills: the domains column, the seeded
-- split between them, and private.check_category_domain, which keeps a
-- service off a skill-only category.

begin;

-- Recount when you add or remove a test:
--   grep -cE '^select (has_|col_|is\(|isnt\(|ok\(|throws_ok\(|lives_ok\()' category_test.sql
select plan(14);

-- Fixtures ------------------------------------------------------------------

insert into auth.users (id, email) values
  ('c0000000-0000-0000-0000-000000000001', 'categories@example.test');

create temporary table t_ctx on commit drop as
select owner_id from public.members
where user_id = 'c0000000-0000-0000-0000-000000000001';

insert into public.services (
  id, owner_id, created_by_user_id, slug, name, service_type,
  input_schema, output_schema, endpoint_url, status
) values (
  'var_srvc_categorytest01', (select owner_id from t_ctx),
  'c0000000-0000-0000-0000-000000000001', 'category-test', 'Category test',
  'tool', '{"type":"object"}', '{"type":"object"}',
  'https://example.test/category', 'draft'
);

-- Structure -----------------------------------------------------------------

select has_table('public', 'categories', 'categories exists');

select hasnt_table('public', 'service_categories', 'service_categories is gone, renamed');

select col_not_null('public', 'categories', 'domains', 'every category has domains');

select throws_ok(
  $test$ insert into public.categories (slug, label, domains) values ('empty-domains', 'Empty', '{}') $test$,
  '23514'::text, null::text,
  'a category with no domain is rejected');

select throws_ok(
  $test$ insert into public.categories (slug, label, domains) values ('odd-domain', 'Odd', '{agent}') $test$,
  '23514'::text, null::text,
  'a domain other than service or skill is rejected');

-- The seeded split -----------------------------------------------------------

select is(
  (select count(*)::int from public.categories where domains = '{service,skill}'),
  222,
  '222 categories are for both services and skills');

select is(
  (select array_agg(slug order by slug) from public.categories where domains = '{service}')
    @> array['weather', 'embeddings', 'llm', 'kyc'],
  true,
  'data feeds and computations stay service-only');

select is(
  (select array_agg(slug order by slug) from public.categories where domains = '{skill}'),
  array['debugging', 'documentation', 'git', 'presentations', 'refactoring', 'spreadsheets'],
  'six categories are skill-only');

select is(
  (select count(*)::int from (
     select sort_order from public.categories group by sort_order having count(*) > 1
   ) as clashes),
  0,
  'every category keeps its own place in the order');

select ok(
  (select sort_order from public.categories where slug = 'git')
    between (select sort_order from public.categories where slug = 'geopolitics')
        and (select sort_order from public.categories where slug = 'governance'),
  'a skill-only category slots into the alphabetical order');

-- Service assignments ---------------------------------------------------------

select lives_ok(
  $test$ insert into public.service_category_assignments (service_id, category_slug)
         values ('var_srvc_categorytest01', 'finance') $test$,
  'a service takes a category for both');

select lives_ok(
  $test$ insert into public.service_category_assignments (service_id, category_slug)
         values ('var_srvc_categorytest01', 'weather') $test$,
  'a service takes a service-only category');

select throws_ok(
  $test$ insert into public.service_category_assignments (service_id, category_slug)
         values ('var_srvc_categorytest01', 'refactoring') $test$,
  '23503'::text, 'category_outside_domain'::text,
  'a service cannot take a skill-only category, reported like an unknown one');

select throws_ok(
  $test$ select public.publish_service(
           (select owner_id from t_ctx), 'c0000000-0000-0000-0000-000000000001',
           'skill-tagged', 'Skill tagged', '', 'tool', array['git'],
           '{"type":"object"}', '{"type":"object"}',
           'https://example.test/skill-tagged', 100) $test$,
  '23503'::text, null::text,
  'publishing a service with a skill-only category fails as an unknown category');

select * from finish();
rollback;
