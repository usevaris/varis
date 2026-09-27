-- supabase/tests/device_auth_test.sql
--
-- The varis login handshake and the tokens it issues. Covers every allowed
-- status change, every rejected one, expiry, and that no browser session can
-- read either table.
--
-- Hashes are fixed 64-character hex strings. The tables store whatever the
-- caller hashed, so the tests need only the right shape.

begin;
select plan(30);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.test');

-- Row-level security ---------------------------------------------------------

select is(
  (select relrowsecurity from pg_class
   where oid = 'public.device_authorisations'::regclass),
  true,
  'device_authorisations has row-level security enabled'
);

select is(
  (select relrowsecurity from pg_class
   where oid = 'public.device_tokens'::regclass),
  true,
  'device_tokens has row-level security enabled'
);

-- Defaults -----------------------------------------------------------------

insert into public.device_authorisations (id, device_code_hash, user_code, device_name)
values ('var_dvau_aaaaaaaaaaaaaa', repeat('a', 64), 'WDJBMJHT', 'alice-laptop');

select is(
  (select status from public.device_authorisations where id = 'var_dvau_aaaaaaaaaaaaaa'),
  'pending',
  'a new handshake is pending'
);

select is(
  (select polling_interval_seconds from public.device_authorisations
   where id = 'var_dvau_aaaaaaaaaaaaaa'),
  5,
  'the polling interval starts at the RFC 8628 default of 5 seconds'
);

-- now() is fixed for the whole transaction, so the default is exact.
select is(
  (select expires_at from public.device_authorisations
   where id = 'var_dvau_aaaaaaaaaaaaaa'),
  now() + interval '10 minutes',
  'a handshake expires 10 minutes after it starts'
);

-- User code format ------------------------------------------------------------

select throws_ok(
  $$ insert into public.device_authorisations (device_code_hash, user_code, device_name)
     values (repeat('b', 64), 'wdjbmjht', 'x') $$,
  '23514'::text,
  null::text,
  'a lowercase user code is rejected; codes are stored normalized'
);

select throws_ok(
  $$ insert into public.device_authorisations (device_code_hash, user_code, device_name)
     values (repeat('b', 64), 'WDJBMJHA', 'x') $$,
  '23514'::text,
  null::text,
  'a user code with a vowel is rejected'
);

select throws_ok(
  $$ insert into public.device_authorisations (device_code_hash, user_code, device_name)
     values (repeat('b', 64), 'WDJBMJHT', 'x') $$,
  '23505'::text,
  null::text,
  'two pending handshakes cannot share a user code'
);

-- Approval ---------------------------------------------------------------------

select throws_ok(
  $$ update public.device_authorisations
     set status = 'approved', decided_at = now()
     where id = 'var_dvau_aaaaaaaaaaaaaa' $$,
  '23514'::text,
  null::text,
  'an approval must say who approved'
);

select lives_ok(
  $$ update public.device_authorisations
     set status = 'approved',
         user_id = '11111111-1111-1111-1111-111111111111',
         decided_at = now()
     where id = 'var_dvau_aaaaaaaaaaaaaa' $$,
  'pending -> approved'
);

select lives_ok(
  $$ update public.device_authorisations
     set last_polled_at = now(), polling_interval_seconds = 10
     where id = 'var_dvau_aaaaaaaaaaaaaa' $$,
  'polling bookkeeping can change at any status'
);

-- Exchange -----------------------------------------------------------------------

select lives_ok(
  $$ update public.device_authorisations
     set status = 'consumed', consumed_at = now()
     where id = 'var_dvau_aaaaaaaaaaaaaa' $$,
  'approved -> consumed'
);

-- The token endpoint exchanges with `where status = 'approved'`, so a second
-- exchange of the same device code matches nothing.
select results_eq(
  $$ with exchanged as (
       update public.device_authorisations
       set status = 'consumed', consumed_at = now()
       where device_code_hash = repeat('a', 64) and status = 'approved'
       returning 1
     )
     select count(*)::int from exchanged $$,
  array[0],
  'a device code exchanges exactly once'
);

select throws_ok(
  $$ update public.device_authorisations
     set status = 'approved', consumed_at = null
     where id = 'var_dvau_aaaaaaaaaaaaaa' $$,
  '23514'::text,
  null::text,
  'consumed -> approved is rejected'
);

-- Denial --------------------------------------------------------------------------

insert into public.device_authorisations (id, device_code_hash, user_code, device_name)
values ('var_dvau_bbbbbbbbbbbbbb', repeat('b', 64), 'BCDFGHJK', 'unknown-host');

select lives_ok(
  $$ update public.device_authorisations
     set status = 'denied',
         user_id = '11111111-1111-1111-1111-111111111111',
         decided_at = now()
     where id = 'var_dvau_bbbbbbbbbbbbbb' $$,
  'pending -> denied'
);

select throws_ok(
  $$ update public.device_authorisations
     set status = 'approved'
     where id = 'var_dvau_bbbbbbbbbbbbbb' $$,
  '23514'::text,
  null::text,
  'denied -> approved is rejected'
);

select lives_ok(
  $$ insert into public.device_authorisations (device_code_hash, user_code, device_name)
     values (repeat('c', 64), 'BCDFGHJK', 'x') $$,
  'a decided handshake frees its user code for reuse'
);

-- Skipping steps and tampering ---------------------------------------------------

insert into public.device_authorisations (id, device_code_hash, user_code, device_name)
values ('var_dvau_dddddddddddddd', repeat('d', 64), 'LMNPQRST', 'x');

select throws_ok(
  $$ update public.device_authorisations
     set status = 'consumed',
         user_id = '11111111-1111-1111-1111-111111111111',
         decided_at = now(),
         consumed_at = now()
     where id = 'var_dvau_dddddddddddddd' $$,
  '23514'::text,
  null::text,
  'pending -> consumed is rejected; approval cannot be skipped'
);

select throws_ok(
  $$ update public.device_authorisations
     set device_code_hash = repeat('e', 64)
     where id = 'var_dvau_dddddddddddddd' $$,
  '23514'::text,
  null::text,
  'the device code hash cannot change'
);

-- Expiry ----------------------------------------------------------------------------

insert into public.device_authorisations (
  id, device_code_hash, user_code, device_name, expires_at
)
values (
  'var_dvau_ffffffffffffff', repeat('f', 64), 'VWXZBCDF', 'x',
  now() - interval '1 minute'
);

select throws_ok(
  $$ update public.device_authorisations
     set status = 'approved',
         user_id = '11111111-1111-1111-1111-111111111111',
         decided_at = now()
     where id = 'var_dvau_ffffffffffffff' $$,
  '23514'::text,
  null::text,
  'an expired handshake cannot be approved'
);

-- Device tokens -----------------------------------------------------------------------

insert into public.device_tokens (
  id, user_id, device_authorisation_id, token_hash, display_prefix, device_name
)
values (
  'var_dvtk_aaaaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111',
  'var_dvau_aaaaaaaaaaaaaa', repeat('1', 64), 'var_dt_Ab3', 'alice-laptop'
);

select is(
  (select expires_at from public.device_tokens where id = 'var_dvtk_aaaaaaaaaaaaaa'),
  now() + interval '180 days',
  'a device token expires 180 days after issue'
);

select throws_ok(
  $$ insert into public.device_tokens (user_id, token_hash, display_prefix, device_name)
     values ('11111111-1111-1111-1111-111111111111', repeat('2', 64), 'var_ak_Ab3', 'x') $$,
  '23514'::text,
  null::text,
  'a device token display prefix must start with var_dt_'
);

select throws_ok(
  $$ insert into public.device_tokens (user_id, token_hash, display_prefix, device_name)
     values ('11111111-1111-1111-1111-111111111111', repeat('1', 64), 'var_dt_Zz9', 'x') $$,
  '23505'::text,
  null::text,
  'two tokens cannot share a hash'
);

select throws_ok(
  $$ insert into public.device_tokens (
       user_id, device_authorisation_id, token_hash, display_prefix, device_name
     )
     values (
       '11111111-1111-1111-1111-111111111111', 'var_dvau_aaaaaaaaaaaaaa',
       repeat('3', 64), 'var_dt_Qq1', 'x'
     ) $$,
  '23505'::text,
  null::text,
  'one handshake issues one token'
);

select lives_ok(
  $$ update public.device_tokens
     set last_used_at = now(), expires_at = now() + interval '180 days'
     where id = 'var_dvtk_aaaaaaaaaaaaaa' $$,
  'use pushes last_used_at and the sliding expiry'
);

select lives_ok(
  $$ update public.device_tokens
     set revoked_at = now()
     where id = 'var_dvtk_aaaaaaaaaaaaaa' $$,
  'a token can be revoked'
);

select throws_ok(
  $$ update public.device_tokens
     set revoked_at = null
     where id = 'var_dvtk_aaaaaaaaaaaaaa' $$,
  '23514'::text,
  null::text,
  'a revoked token cannot be un-revoked'
);

select throws_ok(
  $$ update public.device_tokens
     set user_id = '22222222-2222-2222-2222-222222222222'
     where id = 'var_dvtk_aaaaaaaaaaaaaa' $$,
  '23514'::text,
  null::text,
  'a token cannot be re-pointed at another user'
);

-- Browser sessions see nothing ------------------------------------------------------------

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}',
  true
);

select is(
  (select count(*)::int from public.device_authorisations),
  0,
  'a signed-in user cannot read handshakes, even their own'
);

select is(
  (select count(*)::int from public.device_tokens),
  0,
  'a signed-in user cannot read device tokens, even their own'
);

reset role;

select * from finish();
rollback;
