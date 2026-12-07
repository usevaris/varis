-- supabase/tests/owner_slug_test.sql
--
-- owners.slug: null until a member picks it, its format and uniqueness, the
-- reserved list, the lock once an owner publishes, the default
-- suggest_owner_slug offers, and the GitHub account lookup the publishing
-- webhook uses.

begin;

-- Recount when you add or remove a test:
--   grep -cE '^select (has_|col_|is\(|isnt\(|ok\(|matches\(|throws_ok\(|lives_ok\()' owner_slug_test.sql
select plan(35);

-- Fixtures ------------------------------------------------------------------

-- Ada signs up by email.
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-0000-0000-000000000001', 'ada.lovelace@example.test',
   '{"first_name":"Ada","last_name":"Lovelace"}');

-- Grace signs up with GitHub as "GraceHopper". Supabase Auth adds the
-- identity after the user.
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000002', 'grace@example.test');
insert into auth.identities (provider_id, user_id, identity_data, provider) values
  ('1001', 'a0000000-0000-0000-0000-000000000002',
   '{"sub":"1001","user_name":"GraceHopper"}', 'github');

-- Linus signs up with GitHub as "Admin", a reserved slug.
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000003', 'linus@example.test');
insert into auth.identities (provider_id, user_id, identity_data, provider) values
  ('1002', 'a0000000-0000-0000-0000-000000000003',
   '{"sub":"1002","user_name":"Admin"}', 'github');

-- Ken has no name and no GitHub, and an email local part with a dot.
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000004', 'ken.th@example.test');

-- Vera is a platform admin: Varis's own workspace.
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000005', 'vera@example.test');
insert into private.platform_admins (user_id) values
  ('a0000000-0000-0000-0000-000000000005');

create temporary table t_owner on commit drop as
select m.user_id, m.owner_id
from public.members as m
where m.user_id::text like 'a0000000-0000-0000-0000-00000000000%';

-- Structure -----------------------------------------------------------------

select has_column('public', 'owners', 'slug', 'owners.slug exists');

select col_is_null('public', 'owners', 'slug',
  'slug is nullable: an owner has none until a member picks it');

select has_function('public', 'suggest_owner_slug', array['uuid'],
  'suggest_owner_slug exists');

select has_function('public', 'user_id_for_github_account', array['text'],
  'user_id_for_github_account exists');

-- Null by default -------------------------------------------------------------

select is(
  (select count(*)::int from public.owners
   where id in (select owner_id from t_owner) and slug is not null),
  0,
  'no sign-up sets a slug, GitHub or email');

-- Format and uniqueness -------------------------------------------------------

select lives_ok(
  $test$ update public.owners set slug = 'k'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000004') $test$,
  'a one-character slug is allowed, as GitHub allows it');

select lives_ok(
  $test$ update public.owners set slug = repeat('k', 39)
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000004') $test$,
  'a 39-character slug is allowed');

select throws_ok(
  $test$ update public.owners set slug = repeat('k', 40)
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000004') $test$,
  '23514'::text, null::text,
  'a 40-character slug is rejected');

select throws_ok(
  $test$ update public.owners set slug = 'Ken'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000004') $test$,
  '23514'::text, null::text,
  'an uppercase slug is rejected');

select throws_ok(
  $test$ update public.owners set slug = '-ken'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000004') $test$,
  '23514'::text, null::text,
  'a slug starting with a hyphen is rejected');

select throws_ok(
  $test$ update public.owners set slug = 'ken_th'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000004') $test$,
  '23514'::text, null::text,
  'a slug with an underscore is rejected');

update public.owners set slug = 'gracehopper'
where id = (select owner_id from t_owner
            where user_id = 'a0000000-0000-0000-0000-000000000002');

select throws_ok(
  $test$ update public.owners set slug = 'gracehopper'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000004') $test$,
  '23505'::text, null::text,
  'a slug another owner holds is rejected');

update public.owners set slug = null
where id = (select owner_id from t_owner
            where user_id = 'a0000000-0000-0000-0000-000000000004');

-- Reserved slugs --------------------------------------------------------------

select throws_ok(
  $test$ update public.owners set slug = 'usevaris'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000004') $test$,
  '23514'::text, 'owner_slug_reserved'::text,
  'an ordinary owner cannot take usevaris');

select throws_ok(
  $test$ update public.owners set slug = 'skills'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000004') $test$,
  '23514'::text, 'owner_slug_reserved'::text,
  'an ordinary owner cannot take a product word');

select throws_ok(
  $test$ update public.owners set slug = 'sign-in'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000004') $test$,
  '23514'::text, 'owner_slug_reserved'::text,
  'an ordinary owner cannot take a site path');

select lives_ok(
  $test$ update public.owners set slug = 'usevaris'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000005') $test$,
  'an owner with a platform admin member can take usevaris');

select ok(
  private.is_reserved_owner_slug('varis')
  and private.is_reserved_owner_slug('api')
  and private.is_reserved_owner_slug('admin')
  and private.is_reserved_owner_slug('services')
  and not private.is_reserved_owner_slug('gracehopper'),
  'the reserved list covers the brand, the API, admin, and products, and nothing else here');

-- The lock --------------------------------------------------------------------

select lives_ok(
  $test$ update public.owners set slug = 'grace'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000002') $test$,
  'a slug changes freely before the owner publishes, say to an organisation''s');

insert into public.services (
  owner_id, created_by_user_id, slug, name, service_type,
  input_schema, output_schema, endpoint_url, status
) values (
  (select owner_id from t_owner where user_id = 'a0000000-0000-0000-0000-000000000002'),
  'a0000000-0000-0000-0000-000000000002', 'draft-one', 'Draft one', 'tool',
  '{"type":"object"}', '{"type":"object"}', 'https://example.test/draft', 'draft'
);

select lives_ok(
  $test$ update public.owners set slug = 'grace-h'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000002') $test$,
  'a draft service does not lock the slug');

update public.services set status = 'published'
where slug = 'draft-one'
  and owner_id = (select owner_id from t_owner
                  where user_id = 'a0000000-0000-0000-0000-000000000002');

select throws_ok(
  $test$ update public.owners set slug = 'grace-x'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000002') $test$,
  '23514'::text, 'owner_slug_locked'::text,
  'a published service locks the slug');

select throws_ok(
  $test$ update public.owners set slug = null
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000002') $test$,
  '23514'::text, 'owner_slug_locked'::text,
  'a locked slug cannot be cleared either');

update public.services set status = 'disabled'
where slug = 'draft-one'
  and owner_id = (select owner_id from t_owner
                  where user_id = 'a0000000-0000-0000-0000-000000000002');

select throws_ok(
  $test$ update public.owners set slug = 'grace-x'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000002') $test$,
  '23514'::text, 'owner_slug_locked'::text,
  'a service disabled after publishing keeps the slug locked');

select lives_ok(
  $test$ update public.owners set name = 'Grace''s workspace'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000002') $test$,
  'renaming a locked owner still works: only the slug is locked');

-- Linus's owner published before it had a slug: setting the first one works.
insert into public.services (
  owner_id, created_by_user_id, slug, name, service_type,
  input_schema, output_schema, endpoint_url, status
) values (
  (select owner_id from t_owner where user_id = 'a0000000-0000-0000-0000-000000000003'),
  'a0000000-0000-0000-0000-000000000003', 'early', 'Early', 'tool',
  '{"type":"object"}', '{"type":"object"}', 'https://example.test/early', 'published'
);

select lives_ok(
  $test$ update public.owners set slug = 'linus'
         where id = (select owner_id from t_owner
                     where user_id = 'a0000000-0000-0000-0000-000000000003') $test$,
  'an owner that published with no slug can still set its first one');

-- suggest_owner_slug ----------------------------------------------------------

-- Grace's username, gracehopper, is free again now she moved to grace-h.
select is(
  public.suggest_owner_slug('a0000000-0000-0000-0000-000000000002'),
  'gracehopper',
  'a GitHub user is offered their username, lowercased');

select matches(
  public.suggest_owner_slug('a0000000-0000-0000-0000-000000000003'),
  '^admin-[0-9]{4}$',
  'a reserved GitHub username gets a hyphen and four random digits');

select is(
  public.suggest_owner_slug('a0000000-0000-0000-0000-000000000001'),
  'ada-lovelace',
  'without GitHub, the suggestion is first-last, lowercased');

-- Ken's owner hasn't published, so it can take the name Ada would get.
update public.owners set slug = 'ada-lovelace'
where id = (select owner_id from t_owner
            where user_id = 'a0000000-0000-0000-0000-000000000004');

select matches(
  public.suggest_owner_slug('a0000000-0000-0000-0000-000000000001'),
  '^ada-lovelace-[0-9]{4}$',
  'a taken suggestion gets a hyphen and four random digits');

select is(
  public.suggest_owner_slug('a0000000-0000-0000-0000-000000000004'),
  'ken-th',
  'with no GitHub and no name, the suggestion comes from the email local part');

select is(
  (select count(*)::int from public.owners
   where id = (select owner_id from t_owner
               where user_id = 'a0000000-0000-0000-0000-000000000001')
     and slug is null),
  1,
  'suggesting writes nothing');

select throws_ok(
  $test$ select public.suggest_owner_slug('a0000000-0000-0000-0000-0000000000ff') $test$,
  'P0002'::text, 'user_not_found'::text,
  'an unknown user is an error');

select is(private.slugify('  Zoë  O''Brien!! '), 'zo-o-brien',
  'slugify collapses every run of other characters into one hyphen');

-- user_id_for_github_account --------------------------------------------------

select is(
  public.user_id_for_github_account('1001'),
  'a0000000-0000-0000-0000-000000000002'::uuid,
  'a GitHub user ID resolves to the user who linked it');

select is(
  public.user_id_for_github_account('999999'),
  null,
  'an unlinked GitHub account resolves to nobody');

-- Privileges ------------------------------------------------------------------

select ok(
  not has_function_privilege('authenticated', 'public.suggest_owner_slug(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.suggest_owner_slug(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.user_id_for_github_account(text)', 'execute')
  and not has_function_privilege('anon', 'public.user_id_for_github_account(text)', 'execute'),
  'no browser can call the slug or GitHub lookups');

select * from finish();
rollback;
