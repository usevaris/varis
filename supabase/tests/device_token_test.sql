-- supabase/tests/device_token_test.sql
--
-- exchange_device_code, the token endpoint's poll. Every RFC 8628 outcome,
-- and that an approved handshake yields exactly one token.
--
-- now() is fixed inside a transaction, so a second poll in the same test
-- always looks "too soon". Tests that need a clean poll reset last_polled_at.

begin;
select plan(20);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.test');

create temporary table t_started on commit drop as
select * from public.create_device_authorisation('alice-laptop');

create temporary table t_code on commit drop as
select device_code from t_started;

-- Unknown code ----------------------------------------------------------------

select is(
  (select outcome from public.exchange_device_code('var_dc_nothing')),
  'invalid_grant',
  'an unknown device code is invalid_grant'
);

-- Pending and slow_down --------------------------------------------------------

select is(
  (select outcome from public.exchange_device_code((select device_code from t_code))),
  'authorization_pending',
  'the first poll before approval is authorization_pending'
);

select isnt(
  (select last_polled_at from public.device_authorisations
   where user_code = (select user_code from t_started)),
  null,
  'a poll records when it happened'
);

create temporary table t_slow on commit drop as
select * from public.exchange_device_code((select device_code from t_code));

select is(
  (select outcome from t_slow),
  'slow_down',
  'polling again inside the interval is slow_down'
);

select is(
  (select polling_interval_seconds from t_slow),
  10,
  'slow_down reports the interval grown by 5 seconds'
);

select is(
  (select polling_interval_seconds from public.device_authorisations
   where user_code = (select user_code from t_started)),
  10,
  'slow_down stores the longer interval'
);

-- Approval and exchange ----------------------------------------------------------

update public.device_authorisations
set status = 'approved',
    user_id = '11111111-1111-1111-1111-111111111111',
    decided_at = now()
where user_code = (select user_code from t_started);

-- Approved is collected however soon the poll comes; no slow_down penalty.
create temporary table t_token on commit drop as
select * from public.exchange_device_code((select device_code from t_code));

select is(
  (select outcome from t_token),
  'approved',
  'the first poll after approval collects the token, even inside the interval'
);

select matches(
  (select device_token from t_token),
  '^var_dt_[0-9A-Za-z]{40}$',
  'the token is a var_dt_ secret'
);

select is(
  (select token_expires_at from t_token),
  now() + interval '180 days',
  'the token expires 180 days out'
);

select is(
  (select token_hash from public.device_tokens
   where device_authorisation_id = (select id from public.device_authorisations
     where user_code = (select user_code from t_started))),
  private.hash_secret((select device_token from t_token)),
  'only the hash of the token is stored'
);

select is(
  (select user_id::text from public.device_tokens
   where token_hash = private.hash_secret((select device_token from t_token))),
  '11111111-1111-1111-1111-111111111111',
  'the token acts for the user who approved'
);

select is(
  (select device_name from public.device_tokens
   where token_hash = private.hash_secret((select device_token from t_token))),
  'alice-laptop',
  'the token carries the device name'
);

select is(
  (select display_prefix from public.device_tokens
   where token_hash = private.hash_secret((select device_token from t_token))),
  substr((select device_token from t_token), 1, 13),
  'the display prefix is the first 13 characters'
);

select is(
  (select status from public.device_authorisations
   where user_code = (select user_code from t_started)),
  'consumed',
  'exchanging consumes the handshake'
);

select is(
  (select outcome from public.exchange_device_code((select device_code from t_code))),
  'invalid_grant',
  'a device code exchanges exactly once'
);

select is(
  (select count(*)::int from public.device_tokens
   where user_id = '11111111-1111-1111-1111-111111111111'),
  1,
  'one approval issued one token'
);

-- Denied ------------------------------------------------------------------------

create temporary table t_denied on commit drop as
select * from public.create_device_authorisation('stranger');

update public.device_authorisations
set status = 'denied',
    user_id = '11111111-1111-1111-1111-111111111111',
    decided_at = now()
where user_code = (select user_code from t_denied);

select is(
  (select outcome from public.exchange_device_code((select device_code from t_denied))),
  'access_denied',
  'a denied handshake is access_denied'
);

-- Expired -----------------------------------------------------------------------

-- Built by hand, because a handshake cannot be created already expired.
insert into public.device_authorisations (
  device_code_hash, user_code, device_name, expires_at
)
values (
  private.hash_secret('var_dc_expired'), 'VWXZBCDF', 'old',
  now() - interval '1 minute'
);

select is(
  (select outcome from public.exchange_device_code('var_dc_expired')),
  'expired_token',
  'a handshake past its expiry is expired_token'
);

-- Scoped to this file's user, so real tokens in a local database don't count.
select is(
  (select count(*)::int from public.device_tokens
   where user_id = '11111111-1111-1111-1111-111111111111'),
  1,
  'no outcome but approved issues a token'
);

select ok(
  not has_function_privilege('anon', 'public.exchange_device_code(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.exchange_device_code(text)', 'execute'),
  'only service_role can exchange a device code'
);

select * from finish();
rollback;
