-- supabase/tests/user_names_test.sql
--
-- First and last names from user metadata: first_name and last_name from the
-- email form and profile pane, or GitHub's full name split at the first
-- space, at signup and on every later metadata change.

begin;
select plan(16);

-- private.user_names ----------------------------------------------------------------

select results_eq(
  $$ select * from private.user_names('{"full_name":"Ada King Lovelace"}') $$,
  $$ values ('Ada'::text, 'King Lovelace'::text) $$,
  'a full name splits at the first space'
);

select results_eq(
  $$ select * from private.user_names('{"full_name":"  Ada \t  Lovelace  "}') $$,
  $$ values ('Ada'::text, 'Lovelace'::text) $$,
  'extra whitespace is collapsed before splitting'
);

select results_eq(
  $$ select * from private.user_names('{"full_name":"Ada"}') $$,
  $$ values ('Ada'::text, null::text) $$,
  'a one-word name is a first name only'
);

select results_eq(
  $$ select * from private.user_names('{"name":"Ada Lovelace"}') $$,
  $$ values ('Ada'::text, 'Lovelace'::text) $$,
  'name is used when full_name is missing'
);

select results_eq(
  $$ select * from private.user_names('{"full_name":"  ","user_name":"ada-dev"}') $$,
  $$ values ('ada-dev'::text, null::text) $$,
  'a GitHub account with no name falls back to its username'
);

select results_eq(
  $$ select * from private.user_names('{"preferred_username":"ada-dev"}') $$,
  $$ values ('ada-dev'::text, null::text) $$,
  'preferred_username is used when user_name is missing'
);

select results_eq(
  $$ select * from private.user_names('{"user_name":"  "}') $$,
  $$ values (null::text, null::text) $$,
  'no name and no username gives two nulls'
);

select results_eq(
  $$ select * from private.user_names(null) $$,
  $$ values (null::text, null::text) $$,
  'null metadata gives two nulls'
);

select results_eq(
  $$ select * from private.user_names(
       '{"first_name":"Augusta","last_name":"King","full_name":"Ada Lovelace"}'
     ) $$,
  $$ values ('Augusta'::text, 'King'::text) $$,
  'first_name and last_name win over full_name'
);

select results_eq(
  $$ select * from private.user_names(
       '{"last_name":"King","full_name":"Ada Lovelace"}'
     ) $$,
  $$ values (null::text, 'King'::text) $$,
  'either explicit name alone still wins over full_name'
);

-- Signup through GitHub --------------------------------------------------------------

insert into auth.users (id, email, raw_user_meta_data) values (
  'b1111111-1111-1111-1111-111111111111',
  'ada@example.com',
  '{"full_name":"Ada King Lovelace","name":"Ada King Lovelace","user_name":"ada"}'
);

select results_eq(
  $$ select first_name, last_name from public.users
     where id = 'b1111111-1111-1111-1111-111111111111' $$,
  $$ values ('Ada'::text, 'King Lovelace'::text) $$,
  'a GitHub signup stores the split full name'
);

-- GitHub rewrites the metadata on every sign-in.
update auth.users
set raw_user_meta_data = raw_user_meta_data || '{"avatar_url":"https://x.test/a.png"}'
where id = 'b1111111-1111-1111-1111-111111111111';

select results_eq(
  $$ select first_name, last_name from public.users
     where id = 'b1111111-1111-1111-1111-111111111111' $$,
  $$ values ('Ada'::text, 'King Lovelace'::text) $$,
  'a later GitHub sign-in keeps the split name'
);

-- The profile pane writes first_name and last_name.
update auth.users
set raw_user_meta_data = raw_user_meta_data
  || '{"first_name":"Augusta","last_name":"Lovelace"}'
where id = 'b1111111-1111-1111-1111-111111111111';

select results_eq(
  $$ select first_name, last_name from public.users
     where id = 'b1111111-1111-1111-1111-111111111111' $$,
  $$ values ('Augusta'::text, 'Lovelace'::text) $$,
  'a profile edit replaces the split name'
);

update auth.users
set raw_user_meta_data = raw_user_meta_data || '{"full_name":"Ada L"}'
where id = 'b1111111-1111-1111-1111-111111111111';

select results_eq(
  $$ select first_name, last_name from public.users
     where id = 'b1111111-1111-1111-1111-111111111111' $$,
  $$ values ('Augusta'::text, 'Lovelace'::text) $$,
  'a changed GitHub name never overrides a profile edit'
);

-- Signup by email -------------------------------------------------------------------

insert into auth.users (id, email, raw_user_meta_data) values (
  'b2222222-2222-2222-2222-222222222222',
  'grace@example.com',
  '{"first_name":" Grace ","last_name":"Hopper"}'
);

select results_eq(
  $$ select first_name, last_name from public.users
     where id = 'b2222222-2222-2222-2222-222222222222' $$,
  $$ values ('Grace'::text, 'Hopper'::text) $$,
  'an email signup keeps its trimmed first and last names'
);

select ok(
  not has_schema_privilege('authenticated', 'private', 'usage'),
  'browsers cannot reach private.user_names'
);

select * from finish();
rollback;
