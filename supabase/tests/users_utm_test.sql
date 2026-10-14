-- supabase/tests/users_utm_test.sql
--
-- First-touch sign-up attribution: handle_new_user copies the utm_ tags from
-- user metadata once, cleaned, and record_signup_utm fills them for a GitHub
-- signup. Neither the user nor a later call can change them.

begin;
select plan(18);

-- Signup with tags --------------------------------------------------------------------

insert into auth.users (id, email, raw_user_meta_data) values (
  'a1111111-1111-1111-1111-111111111111',
  'tagged@example.com',
  '{"utm_source":" LinkedIn ","utm_campaign":"L1"}'
);

select is(
  (select signup_utm_source from public.users
   where id = 'a1111111-1111-1111-1111-111111111111'),
  'linkedin',
  'utm_source is trimmed and lowercased'
);

select is(
  (select signup_utm_campaign from public.users
   where id = 'a1111111-1111-1111-1111-111111111111'),
  'l1',
  'utm_campaign is stored, lowercased'
);

select is(
  (select signup_utm_medium from public.users
   where id = 'a1111111-1111-1111-1111-111111111111'),
  null,
  'a missing tag is null'
);

-- Signup without tags -------------------------------------------------------------------

insert into auth.users (id, email, raw_user_meta_data) values
  ('a2222222-2222-2222-2222-222222222222', 'empty@example.com', '{}'),
  ('a3333333-3333-3333-3333-333333333333', 'nometa@example.com', null),
  ('a4444444-4444-4444-4444-444444444444', 'blank@example.com',
   '{"utm_source":"   ","utm_medium":""}');

select is(
  (select count(*)::int from public.users
   where id in (
     'a2222222-2222-2222-2222-222222222222',
     'a3333333-3333-3333-3333-333333333333',
     'a4444444-4444-4444-4444-444444444444'
   )
     and signup_utm_source is null
     and signup_utm_medium is null
     and signup_utm_campaign is null),
  3,
  'empty, missing, and blank metadata leave all three columns null'
);

-- Long values ----------------------------------------------------------------------------

insert into auth.users (id, email, raw_user_meta_data) values (
  'a5555555-5555-5555-5555-555555555555',
  'long@example.com',
  jsonb_build_object('utm_source', repeat('x', 500))
);

select is(
  (select char_length(signup_utm_source) from public.users
   where id = 'a5555555-5555-5555-5555-555555555555'),
  100,
  'a 500-character tag is cut to 100'
);

-- Metadata changes after signup ---------------------------------------------------------

update auth.users
set raw_user_meta_data = '{"utm_source":"reddit","first_name":"Ada"}'
where id = 'a1111111-1111-1111-1111-111111111111';

select is(
  (select signup_utm_source from public.users
   where id = 'a1111111-1111-1111-1111-111111111111'),
  'linkedin',
  'editing metadata after signup does not change the first touch'
);

-- Row-level security ---------------------------------------------------------------------

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"a1111111-1111-1111-1111-111111111111","role":"authenticated"}',
  true
);

-- Either outcome blocks the write: no update policy (zero rows) or no update
-- privilege (an error). The assertion checks the row, not which one it was.
do $$
begin
  update public.users
  set signup_utm_source = 'forged',
      signup_utm_medium = 'forged',
      signup_utm_campaign = 'forged'
  where id = 'a1111111-1111-1111-1111-111111111111';
exception when insufficient_privilege then null;
end;
$$;

select is(
  (select signup_utm_source from public.users
   where id = 'a1111111-1111-1111-1111-111111111111'),
  'linkedin',
  'a user cannot update their own utm columns'
);

do $$
begin
  update public.users
  set signup_utm_source = 'forged'
  where id = 'a2222222-2222-2222-2222-222222222222';
exception when insufficient_privilege then null;
end;
$$;

reset role;

select is(
  (select signup_utm_source from public.users
   where id = 'a2222222-2222-2222-2222-222222222222'),
  null,
  'a user cannot update another user''s utm columns'
);

select ok(
  not has_function_privilege(
    'authenticated', 'public.record_signup_utm(uuid, text, text, text)', 'execute'
  ),
  'authenticated cannot call record_signup_utm'
);

select ok(
  not has_function_privilege(
    'anon', 'public.record_signup_utm(uuid, text, text, text)', 'execute'
  ),
  'anon cannot call record_signup_utm'
);

select ok(
  has_function_privilege(
    'service_role', 'public.record_signup_utm(uuid, text, text, text)', 'execute'
  ),
  'service_role can call record_signup_utm'
);

-- record_signup_utm ----------------------------------------------------------------------

select is(
  public.record_signup_utm(
    'a2222222-2222-2222-2222-222222222222', ' X ', 'Social', 'X3'
  ),
  true,
  'record_signup_utm reports a change for a new user with null tags'
);

select results_eq(
  $$ select signup_utm_source, signup_utm_medium, signup_utm_campaign
     from public.users where id = 'a2222222-2222-2222-2222-222222222222' $$,
  $$ values ('x'::text, 'social'::text, 'x3'::text) $$,
  'record_signup_utm stores cleaned tags'
);

select is(
  public.record_signup_utm(
    'a2222222-2222-2222-2222-222222222222', 'reddit', null, 'r9'
  ),
  false,
  'a second call changes nothing'
);

select is(
  (select signup_utm_source from public.users
   where id = 'a2222222-2222-2222-2222-222222222222'),
  'x',
  'record_signup_utm never overwrites stored tags'
);

select is(
  public.record_signup_utm(
    'a1111111-1111-1111-1111-111111111111', 'reddit', null, null
  ),
  false,
  'record_signup_utm leaves an email signup''s tags alone'
);

-- An existing user signing in with GitHub through a tagged link.
update public.users
set created_at = now() - interval '11 minutes'
where id = 'a3333333-3333-3333-3333-333333333333';

select is(
  public.record_signup_utm(
    'a3333333-3333-3333-3333-333333333333', 'reddit', null, 'r9'
  ),
  false,
  'record_signup_utm skips a user created more than ten minutes ago'
);

select is(
  (select signup_utm_source from public.users
   where id = 'a3333333-3333-3333-3333-333333333333'),
  null,
  'the older user keeps null tags'
);

select * from finish();
rollback;
