-- Agent layer tests.
--
-- Run with:  supabase test db
--
-- Conventions, all learned the hard way:
--
--   $test$ instead of $$   Bare double-dollar gets split into "$ $" by some
--                          editors, which reads as a syntax error.
--
--   ::text casts           pgTAP overloads throws_ok on both text and int4 for
--                          the error code. Untyped nulls cannot resolve.
--
--   No lookups by name     Reference rows by ID. A test that finds its target
--                          with `where name = ...` matches zero rows the day
--                          the name changes, and a zero-row insert throws
--                          nothing, so the test passes while nothing works.
--
--   Assert existence       Before asserting a value is null, assert the row
--                          exists. Zero rows also returns null.
--
-- Recount the plan when you add or remove a test:
--   grep -cE '^select (has_|col_|is\(|isnt\(|matches\(|throws_ok\(|lives_ok\()' agents_test.sql

begin;

select plan(39);

-- Structure ------------------------------------------------------------------

select has_table('public', 'agents', 'agents table exists');
select has_table('public', 'agent_credentials', 'agent_credentials table exists');
select has_table('public', 'agent_categories', 'agent_categories table exists');

select has_function('private', 'generate_secret', array['text', 'integer'],
  'generate_secret exists');
select has_function('private', 'hash_secret', array['text'], 'hash_secret exists');
select has_function('public', 'is_agent_member', array['text'],
  'is_agent_member helper exists');
select has_function('public', 'create_agent', 'create_agent RPC exists');

select col_is_null('public', 'agents', 'daily_credit_limit',
  'daily_credit_limit is nullable, because null means no limit');

select is(
  (select relrowsecurity from pg_class where oid = 'public.agents'::regclass),
  true,
  'row-level security is enabled on agents'
);

select is(
  (select relrowsecurity from pg_class where oid = 'public.agent_credentials'::regclass),
  true,
  'row-level security is enabled on agent_credentials'
);

-- create_agent must not be callable from a browser session -----------------------
-- It mints a bearer token and does not check membership.

select is(
  has_function_privilege('authenticated',
    'public.create_agent(text, text, uuid, integer, integer, text[])', 'execute'),
  false,
  'authenticated cannot execute create_agent'
);

select is(
  has_function_privilege('anon',
    'public.create_agent(text, text, uuid, integer, integer, text[])', 'execute'),
  false,
  'anon cannot execute create_agent'
);

select is(
  has_function_privilege('service_role',
    'public.create_agent(text, text, uuid, integer, integer, text[])', 'execute'),
  true,
  'service_role can execute create_agent'
);

-- Secret generation ----------------------------------------------------------------

select matches(
  private.generate_secret('ak'),
  '^var_ak_[0-9A-Za-z]{64}$',
  'generate_secret produces the documented shape'
);

select is(
  length(private.generate_secret('sk')),
  71,
  'a secret is 71 characters: var_ + 2 + _ + 64'
);

select is(
  (select count(distinct private.generate_secret('ak'))::int
   from generate_series(1, 300)),
  300,
  '300 generated secrets are all distinct'
);

select throws_ok(
  $test$ select private.generate_secret('agent') $test$,
  'P0001'::text,
  null::text,
  'a kind longer than 2 characters is rejected'
);

select throws_ok(
  $test$ select private.generate_secret('ak', 8) $test$,
  'P0001'::text,
  null::text,
  'a secret shorter than 24 characters is rejected'
);

select matches(
  private.hash_secret('var_ak_test'),
  '^[0-9a-f]{64}$',
  'hash_secret returns 64 hex characters'
);

select is(
  private.hash_secret('same input'),
  private.hash_secret('same input'),
  'hashing is deterministic, or gateway lookups would miss'
);

select isnt(
  private.hash_secret('input a'),
  private.hash_secret('input b'),
  'different inputs hash differently'
);

-- Set up an owner ---------------------------------------------------------------------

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
  '{"provider":"email","providers":["email"]}', '{}'
);

-- create_agent, unrestricted ------------------------------------------------------------

create temporary table result_unrestricted as
select * from public.create_agent(
  (select owner_id from public.members
   where user_id = '11111111-1111-1111-1111-111111111111'),
  'Production scraper',
  '11111111-1111-1111-1111-111111111111',
  50000,
  500,
  null
);

select matches(
  (select agent_id from result_unrestricted),
  '^var_agnt_[0-9A-Za-z]{14}$',
  'create_agent returns a prefixed agent ID'
);

select matches(
  (select secret from result_unrestricted),
  '^var_ak_[0-9A-Za-z]{64}$',
  'create_agent returns a plaintext secret once'
);

select is(
  (select display_prefix from result_unrestricted),
  substr((select secret from result_unrestricted), 1, 13),
  'the display prefix is the first 13 characters of the secret'
);

select is(
  (select category_scope from public.agents
   where id = (select agent_id from result_unrestricted)),
  'all',
  'no category list means unrestricted scope'
);

select is(
  (select count(*)::int from public.agent_categories
   where agent_id = (select agent_id from result_unrestricted)),
  0,
  'an unrestricted agent has no scope rows'
);

-- The secret must be recoverable only by hash --------------------------------------------

select is(
  (select count(*)::int from public.agent_credentials
   where secret_hash = private.hash_secret((select secret from result_unrestricted))),
  1,
  'the gateway can find the credential by hashing the incoming secret'
);

select is(
  (select count(*)::int from public.agent_credentials
   where secret_hash = (select secret from result_unrestricted)),
  0,
  'the plaintext secret is nowhere in the table'
);

select is(
  (select credential_type from public.agent_credentials
   where agent_id = (select agent_id from result_unrestricted)),
  'key',
  'a dashboard-minted credential is of type key'
);

-- create_agent, scoped -----------------------------------------------------------------------

create temporary table result_scoped as
select * from public.create_agent(
  (select owner_id from public.members
   where user_id = '11111111-1111-1111-1111-111111111111'),
  'Data only agent',
  '11111111-1111-1111-1111-111111111111',
  null,
  null,
  array['datasets', 'search']
);

select is(
  (select category_scope from public.agents
   where id = (select agent_id from result_scoped)),
  'listed',
  'a category list produces listed scope'
);

select is(
  (select count(*)::int from public.agent_categories
   where agent_id = (select agent_id from result_scoped)),
  2,
  'both requested categories are recorded'
);

select is(
  (select daily_credit_limit from public.agents
   where id = (select agent_id from result_scoped)),
  null,
  'a null limit stays null rather than becoming zero'
);

-- Constraints --------------------------------------------------------------------------------

select throws_ok(
  $test$
    select public.create_agent(
      (select owner_id from public.members
       where user_id = '11111111-1111-1111-1111-111111111111'),
      'Bad category agent',
      '11111111-1111-1111-1111-111111111111'::uuid,
      null, null, array['nonexistent_category']
    )
  $test$,
  '23503'::text,
  null::text,
  'an invented category is rejected by the foreign key'
);

select throws_ok(
  $test$
    update public.agents set category_scope = 'some'
    where id = (select agent_id from result_scoped)
  $test$,
  '23514'::text,
  null::text,
  'an unrecognised category scope is rejected'
);

select throws_ok(
  $test$
    update public.agents set daily_credit_limit = 0
    where id = (select agent_id from result_scoped)
  $test$,
  '23514'::text,
  null::text,
  'a zero daily limit is rejected, since null is how you say unlimited'
);

-- Insert the hash of the secret that already exists. The earlier version of
-- this test hashed an unrelated string, which is not a duplicate, so nothing
-- threw and the test passed while proving nothing.
select throws_ok(
  $test$
    insert into public.agent_credentials (agent_id, credential_type, secret_hash, display_prefix)
    select agent_id, 'key', private.hash_secret(secret), 'var_ak_xxxxxx'
    from result_unrestricted
  $test$,
  '23505'::text,
  null::text,
  'two credentials cannot share a secret hash'
);

select throws_ok(
  $test$
    insert into public.agent_credentials (agent_id, credential_type, secret_hash, display_prefix, expires_at)
    select agent_id, 'key', private.hash_secret('another'), 'var_ak_yyyyyy', now() + interval '1 day'
    from result_unrestricted
  $test$,
  '23514'::text,
  null::text,
  'a key credential cannot carry an expiry, which is an OAuth field'
);

-- Revocation is a state, not a deletion ----------------------------------------------------------

select lives_ok(
  $test$
    update public.agents set revoked_at = now()
    where id = (select agent_id from result_scoped)
  $test$,
  'an agent is revoked by setting revoked_at'
);

select is(
  (select count(*)::int from public.agents
   where id = (select agent_id from result_scoped)),
  1,
  'a revoked agent still exists, so its history stays attributable'
);

select * from finish();

rollback;