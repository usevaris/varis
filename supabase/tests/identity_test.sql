-- Identity layer tests.
--
-- Run with:  supabase test db
--
-- The signup trigger is the load-bearing piece. If it is wrong, every account
-- created afterward is broken, and you find out weeks later when someone cannot
-- publish. These tests are the reason you find out in seconds instead.
--
-- Three conventions here, all learned the hard way:
--
--   $test$ instead of $$   Bare double-dollar gets split into "$ $" by some
--                          editors and formatters, which reads as a syntax
--                          error with no useful message.
--
--   ::text casts           pgTAP overloads throws_ok on both text and int4 for
--                          the error code argument. Untyped nulls cannot
--                          resolve between them.
--
--   No lookups by name     Reference rows by ID. A test that finds its target
--                          with `where name = ...` silently matches zero rows
--                          the day the name changes, and an insert affecting
--                          zero rows throws nothing.

begin;

-- Assertion count. pgTAP fails the file if this does not match exactly, so
-- recount when you add or remove a test:
--   grep -cE '^select (has_|col_|is\(|isnt\(|matches\(|throws_ok\(|lives_ok\()' identity_test.sql
select plan(44);

-- Structure ------------------------------------------------------------------

select has_schema('private', 'private schema exists');

select has_table('public', 'owners', 'owners table exists');
select has_table('public', 'users', 'users table exists');
select has_table('public', 'members', 'members table exists');
select has_table('public', 'categories', 'categories table exists');

select has_function('private', 'generate_id', array['text'], 'generate_id exists');
select has_function('public', 'is_member', array['text'], 'is_member helper exists');
select has_function('public', 'handle_new_user', 'signup trigger function exists');
select has_function('public', 'handle_user_updated', 'update trigger function exists');

select has_column('public', 'users', 'first_name', 'users.first_name exists');
select has_column('public', 'users', 'last_name', 'users.last_name exists');

select col_is_null('public', 'users', 'first_name',
  'first_name is nullable, because email signups carry no metadata');

select col_type_is('public', 'members', 'role', 'text',
  'members.role is text rather than an enum');

-- ID generation --------------------------------------------------------------------

select matches(
  private.generate_id('ownr'),
  '^var_ownr_[0-9A-Za-z]{14}$',
  'generate_id produces the documented shape'
);

select is(
  length(private.generate_id('srvc')),
  23,
  'an ID is 23 characters: var_ + 4 + _ + 14'
);

select isnt(
  private.generate_id('ownr'),
  private.generate_id('ownr'),
  'two consecutive calls differ'
);

select is(
  (select count(distinct private.generate_id('ownr'))::int
   from generate_series(1, 500)),
  500,
  '500 generated IDs are all distinct'
);

-- raise exception without an explicit errcode reports P0001.
select throws_ok(
  $test$ select private.generate_id('owner') $test$,
  'P0001'::text,
  null::text,
  'an entity code longer than 4 characters is rejected'
);

select throws_ok(
  $test$ select private.generate_id('OWNR') $test$,
  'P0001'::text,
  null::text,
  'an uppercase entity code is rejected'
);

-- Row-level security is on -----------------------------------------------------------
-- Without this, the publishable key reads every row in the table. The
-- publishable key ships in the browser bundle by design.

select is(
  (select relrowsecurity from pg_class where oid = 'public.owners'::regclass),
  true,
  'row-level security is enabled on owners'
);

select is(
  (select relrowsecurity from pg_class where oid = 'public.users'::regclass),
  true,
  'row-level security is enabled on users'
);

select is(
  (select relrowsecurity from pg_class where oid = 'public.members'::regclass),
  true,
  'row-level security is enabled on members'
);

-- Signup provisioning, with name metadata ---------------------------------------------

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, created_at, updated_at,
  raw_app_meta_data, raw_user_meta_data
) values (
  '00000000-0000-0000-0000-000000000000',
  '11111111-1111-1111-1111-111111111111',
  'authenticated', 'authenticated',
  'gustin@example.com', extensions.crypt('password', extensions.gen_salt('bf')),
  now(), now(), now(),
  '{"provider":"email","providers":["email"]}',
  '{"first_name":"Gustin","last_name":"Ojeh"}'
);

select is(
  (select count(*)::int from public.users
   where id = '11111111-1111-1111-1111-111111111111'),
  1,
  'signup creates exactly one user row'
);

select is(
  (select count(*)::int from public.members
   where user_id = '11111111-1111-1111-1111-111111111111'),
  1,
  'signup creates exactly one membership'
);

select is(
  (select role from public.members
   where user_id = '11111111-1111-1111-1111-111111111111'),
  'admin',
  'the first membership is admin'
);

select matches(
  (select owner_id from public.members
   where user_id = '11111111-1111-1111-1111-111111111111'),
  '^var_ownr_[0-9A-Za-z]{14}$',
  'the provisioned owner carries a prefixed ID'
);

select is(
  (
    select o.name
    from public.owners o
    join public.members m on m.owner_id = o.id
    where m.user_id = '11111111-1111-1111-1111-111111111111'
  ),
  'Untitled Workspace',
  'a new owner starts as Untitled Workspace'
);

select is(
  (select first_name from public.users
   where id = '11111111-1111-1111-1111-111111111111'),
  'Gustin',
  'first_name maps from raw_user_meta_data at signup'
);

select is(
  (select last_name from public.users
   where id = '11111111-1111-1111-1111-111111111111'),
  'Ojeh',
  'last_name maps from raw_user_meta_data at signup'
);

-- Signup without name metadata -----------------------------------------------------------

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, created_at, updated_at,
  raw_app_meta_data, raw_user_meta_data
) values (
  '00000000-0000-0000-0000-000000000000',
  '22222222-2222-2222-2222-222222222222',
  'authenticated', 'authenticated',
  'nometadata@example.com', extensions.crypt('password', extensions.gen_salt('bf')),
  now(), now(), now(),
  '{"provider":"email","providers":["email"]}', '{}'
), (
  '00000000-0000-0000-0000-000000000000',
  '33333333-3333-3333-3333-333333333333',
  'authenticated', 'authenticated',
  'blank@example.com', extensions.crypt('password', extensions.gen_salt('bf')),
  now(), now(), now(),
  '{"provider":"email","providers":["email"]}',
  '{"first_name":"   ","last_name":""}'
);

select is(
  (select first_name from public.users
   where id = '22222222-2222-2222-2222-222222222222'),
  null,
  'a signup with no metadata leaves first_name null'
);

select is(
  (select first_name from public.users
   where id = '33333333-3333-3333-3333-333333333333'),
  null,
  'whitespace-only metadata becomes null rather than a blank string'
);

-- Scoped to this file's users, so real accounts in a local database don't
-- change the count.
select is(
  (select count(distinct owner_id)::int from public.members
   where user_id in (
     '11111111-1111-1111-1111-111111111111',
     '22222222-2222-2222-2222-222222222222',
     '33333333-3333-3333-3333-333333333333'
   )),
  3,
  'three signups produce three separate owners'
);

-- The update trigger ------------------------------------------------------------------------

update auth.users
set raw_user_meta_data = '{"first_name":"Augustine","last_name":"Ojeh"}'
where id = '11111111-1111-1111-1111-111111111111';

select is(
  (select first_name from public.users
   where id = '11111111-1111-1111-1111-111111111111'),
  'Augustine',
  'changing metadata updates first_name'
);

update auth.users
set email = 'gustin@varis.cx'
where id = '11111111-1111-1111-1111-111111111111';

select is(
  (select email from public.users
   where id = '11111111-1111-1111-1111-111111111111'),
  'gustin@varis.cx',
  'changing the auth email updates the projected email'
);

-- A sign-in touches auth.users without changing email or metadata. The when
-- clause on the trigger should skip it entirely.
update auth.users
set last_sign_in_at = now()
where id = '11111111-1111-1111-1111-111111111111';

select is(
  (select first_name from public.users
   where id = '11111111-1111-1111-1111-111111111111'),
  'Augustine',
  'a sign-in does not disturb the projected row'
);

select is (
  (select count(*)::integer
   from public.transactions t
   join public.members m on m.owner_id = t.owner_id
   where m.user_id = '11111111-1111-1111-1111-111111111111'
     and t.transaction_type = 'grant'),
  0,
  'signup writes no grant: an owner earns one by its first key action'
);

select is (
  (select b.available_credits
   from public.balances b
   join public.members m on m.owner_id = b.owner_id
   where m.user_id = '11111111-1111-1111-1111-111111111111'),
  0::bigint,
  'a new owner starts with an empty balance'
);

-- Constraints ------------------------------------------------------------------------------

select throws_ok(
  $test$
    update public.members set role = 'owner'
    where user_id = '11111111-1111-1111-1111-111111111111'
  $test$,
  '23514'::text,
  null::text,
  'an unrecognised role is rejected by the check constraint'
);

select lives_ok(
  $test$
    update public.members set role = 'member'
    where user_id = '11111111-1111-1111-1111-111111111111'
  $test$,
  'member is an accepted role'
);

-- Reference the target owner by ID. Looking it up by name would match zero rows
-- the day the default name changes, and a zero-row insert throws nothing.
select throws_ok(
  $test$
    insert into public.members (user_id, owner_id, role)
    select '11111111-1111-1111-1111-111111111111', owner_id, 'member'
    from public.members
    where user_id = '22222222-2222-2222-2222-222222222222'
  $test$,
  '23505'::text,
  null::text,
  'a second membership for one user is rejected while the MVP index stands'
);

select throws_ok(
  $test$ insert into public.owners (id, name) values ('ownr_bad', 'Bad ID') $test$,
  '23514'::text,
  null::text,
  'an owner ID with the wrong prefix is rejected'
);

select throws_ok(
  $test$ insert into public.owners (name) values ('   ') $test$,
  '23514'::text,
  null::text,
  'a blank owner name is rejected'
);

-- Categories ----------------------------------------------------------------------------------

-- The service categories mirror ServiceCategory in the SDK and openapi.yaml
-- (usevaris/docs). If this count changes, both sides changed together.
select is(
  (select count(*)::int from public.categories where 'service' = any (domains)),
  252,
  'all 252 SDK categories are seeded as service categories'
);

select is(
  (select count(*)::int from public.categories
   where slug in ('data', 'compute', 'communication', 'developer')),
  0,
  'the categories that drifted from the SDK are gone'
);

select * from finish();

rollback;