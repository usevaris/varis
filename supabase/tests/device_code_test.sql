-- supabase/tests/device_code_test.sql
--
-- create_device_authorisation, the start of varis login. The table's own rules
-- are in device_auth_test.sql; this covers what the function hands back and
-- what it stores.

begin;
select plan(12);

create temporary table t_started on commit drop as
select * from public.create_device_authorisation('  alice-laptop  ');

select matches(
  (select device_code from t_started),
  '^var_dc_[0-9A-Za-z]{40}$',
  'the device code is a var_dc_ secret'
);

select matches(
  (select user_code from t_started),
  '^[BCDFGHJKLMNPQRSTVWXZ]{8}$',
  'the user code is 8 characters from the base-20 alphabet'
);

select is(
  (select polling_interval_seconds from t_started),
  5,
  'the polling interval is 5 seconds'
);

select is(
  (select expires_at from t_started),
  now() + interval '10 minutes',
  'the handshake expires in 10 minutes'
);

select is(
  (select device_code_hash from public.device_authorisations
   where user_code = (select user_code from t_started)),
  private.hash_secret((select device_code from t_started)),
  'only the hash of the device code is stored'
);

select is(
  (select count(*)::int from public.device_authorisations
   where device_code_hash = (select device_code from t_started)),
  0,
  'the device code itself is never stored'
);

select is(
  (select device_name from public.device_authorisations
   where user_code = (select user_code from t_started)),
  'alice-laptop',
  'the device name is trimmed'
);

select is(
  (select status from public.device_authorisations
   where user_code = (select user_code from t_started)),
  'pending',
  'the handshake starts pending'
);

select throws_ok(
  $$ select * from public.create_device_authorisation('   ') $$,
  '22023'::text,
  null::text,
  'a blank device name is rejected'
);

create temporary table t_long on commit drop as
select * from public.create_device_authorisation(repeat('x', 127) || ' yz');

select is(
  (select device_name from public.device_authorisations
   where user_code = (select user_code from t_long)),
  repeat('x', 127),
  'a device name over 128 characters is truncated, and the cut is trimmed'
);

-- Probabilistic, but a biased or broken generator fails it: 200 codes drawn
-- from 20^8 collide with odds of about 1 in 1.3 million.
select is(
  (select count(distinct private.generate_user_code())::int
   from generate_series(1, 200)),
  200,
  'user codes do not repeat across 200 draws'
);

select ok(
  not has_function_privilege('anon', 'public.create_device_authorisation(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.create_device_authorisation(text)', 'execute'),
  'only service_role can start a handshake'
);

select * from finish();
rollback;
