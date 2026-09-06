-- Identity layer tests.
--
-- Run with:  supabase test db
--
-- The signup trigger is the load-bearing piece. If it is wrong, every account
-- created afterward is broken, and you find out weeks later when someone cannot
-- publish. These tests are the reason you find out in seconds instead.
begin;

select
  plan(26);

-- Structure ------------------------------------------------------------------
select
  has_schema('private', 'private schema exists');

select
  has_table('public', 'owners', 'owners table exists');

select
  has_table('public', 'users', 'users table exists');

select
  has_table('public', 'members', 'members table exists');

select
  has_table(
    'public',
    'service_categories',
    'service_categories table exists'
  );

select
  has_function(
    'private',
    'generate_id',
    array ['text'],
    'generate_id exists'
  );

select
  has_function(
    'public',
    'is_member',
    array ['text'],
    'is_member helper exists'
  );

select
  has_function(
    'public',
    'handle_new_user',
    'signup trigger function exists'
  );

-- role is text, not an enum ------------------------------------------------------
select
  col_type_is(
    'public',
    'members',
    'role',
    'text',
    'members.role is text rather than an enum'
  );

-- ID generation --------------------------------------------------------------------
select
  matches(
    private.generate_id('ownr'),
    '^var_ownr_[0-9A-Za-z]{14}$',
    'generate_id produces the documented shape'
  );

select
  is(
    length(private.generate_id('srvc')),
    23,
    'an ID is 23 characters: var_ + 4 + _ + 14'
  );

select
  isnt(
    private.generate_id('ownr'),
    private.generate_id('ownr'),
    'two consecutive calls differ'
  );

select
  is(
    (
      select
        count(distinct private.generate_id('ownr')) :: int
      from
        generate_series(1, 500)
    ),
    500,
    '500 generated IDs are all distinct'
  );

select
  throws_ok(
    $ $
    select
      private.generate_id('owner') $ $,
      null,
      null,
      'an entity code longer than 4 characters is rejected'
  );

select
  throws_ok(
    $ $
    select
      private.generate_id('OWNR') $ $,
      null,
      null,
      'an uppercase entity code is rejected'
  );

-- Row-level security is on -----------------------------------------------------------
-- Without this, the publishable key reads every row in the table. The
-- publishable key ships in the browser bundle by design.
select
  is(
    (
      select
        relrowsecurity
      from
        pg_class
      where
        oid = 'public.owners' :: regclass
    ),
    true,
    'row-level security is enabled on owners'
  );

select
  is(
    (
      select
        relrowsecurity
      from
        pg_class
      where
        oid = 'public.members' :: regclass
    ),
    true,
    'row-level security is enabled on members'
  );

-- Signup provisioning ------------------------------------------------------------------
insert into
  auth.users (
    instance_id,
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    created_at,
    updated_at,
    raw_app_meta_data,
    raw_user_meta_data
  )
values
  (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-1111-1111-111111111111',
    'authenticated',
    'authenticated',
    'gustin@example.com',
    extensions.crypt('password', extensions.gen_salt('bf')),
    now(),
    now(),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{}'
  );

select
  is(
    (
      select
        count(*) :: int
      from
        public.users
      where
        id = '11111111-1111-1111-1111-111111111111'
    ),
    1,
    'signup creates exactly one user row'
  );

select
  is(
    (
      select
        count(*) :: int
      from
        public.members
      where
        user_id = '11111111-1111-1111-1111-111111111111'
    ),
    1,
    'signup creates exactly one membership'
  );

select
  is(
    (
      select
        role
      from
        public.members
      where
        user_id = '11111111-1111-1111-1111-111111111111'
    ),
    'admin',
    'the first membership is admin'
  );

select
  matches(
    (
      select
        owner_id
      from
        public.members
      where
        user_id = '11111111-1111-1111-1111-111111111111'
    ),
    '^var_ownr_[0-9A-Za-z]{14}$',
    'the provisioned owner carries a prefixed ID'
  );

select
  is(
    (
      select
        o.name
      from
        public.owners o
        join public.members m on m.owner_id = o.id
      where
        m.user_id = '11111111-1111-1111-1111-111111111111'
    ),
    'Gustin''s workspace',
    'workspace name derives from the email local part'
  );

-- Messy email addresses --------------------------------------------------------------------
insert into
  auth.users (
    instance_id,
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    created_at,
    updated_at,
    raw_app_meta_data,
    raw_user_meta_data
  )
values
  (
    '00000000-0000-0000-0000-000000000000',
    '22222222-2222-2222-2222-222222222222',
    'authenticated',
    'authenticated',
    'g.okafor99@company.com',
    extensions.crypt('password', extensions.gen_salt('bf')),
    now(),
    now(),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{}'
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '33333333-3333-3333-3333-333333333333',
    'authenticated',
    'authenticated',
    '12345@example.com',
    extensions.crypt('password', extensions.gen_salt('bf')),
    now(),
    now(),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{}'
  );

select
  is(
    (
      select
        o.name
      from
        public.owners o
        join public.members m on m.owner_id = o.id
      where
        m.user_id = '22222222-2222-2222-2222-222222222222'
    ),
    'G Okafor''s workspace',
    'punctuation and digits are stripped from the workspace name'
  );

select
  is(
    (
      select
        o.name
      from
        public.owners o
        join public.members m on m.owner_id = o.id
      where
        m.user_id = '33333333-3333-3333-3333-333333333333'
    ),
    'My workspace',
    'an unusable local part falls back to a generic name'
  );

select
  is(
    (
      select
        count(distinct owner_id) :: int
      from
        public.members
    ),
    3,
    'three signups produce three separate owners'
  );

-- Constraints ------------------------------------------------------------------------------
select
  throws_ok(
    $ $
    update
      public.members
    set
      role = 'owner'
    where
      user_id = '11111111-1111-1111-1111-111111111111' $ $,
      '23514',
      null,
      'an unrecognised role is rejected by the check constraint'
  );

select
  lives_ok(
    $ $
    update
      public.members
    set
      role = 'member'
    where
      user_id = '11111111-1111-1111-1111-111111111111' $ $,
      'member is an accepted role'
  );

select
  throws_ok(
    $ $
    insert into
      public.members (user_id, owner_id, role)
    select
      '11111111-1111-1111-1111-111111111111',
      id,
      'member'
    from
      public.owners
    where
      name = 'My workspace' $ $,
      '23505',
      null,
      'a second membership for one user is rejected while the MVP index stands'
  );

select
  throws_ok(
    $ $
    insert into
      public.owners (id, name)
    values
      ('ownr_bad', 'Bad ID') $ $,
      '23514',
      null,
      'an owner ID with the wrong prefix is rejected'
  );

-- Categories ----------------------------------------------------------------------------------
select
  is(
    (
      select
        count(*) :: int
      from
        public.service_categories
    ),
    7,
    'all seven categories are seeded'
  );

select
  *
from
  finish();

rollback;