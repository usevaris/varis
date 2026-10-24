-- supabase/tests/expire_stale_invocations_test.sql
--
-- expire_stale_invocations closes out calls the gateway abandoned, on both
-- tables: the invocation fails with timeout, and its hold fails too. Failing
-- the hold is the release, so the owner's available balance recovers and no
-- earning appears. invocation_test.sql covers an abandoned call with no hold.

begin;

select plan (10);

select ok (
  not has_function_privilege ('authenticated', 'public.expire_stale_invocations(interval)', 'execute'),
  'signed-in users cannot run the sweeper'
);

-- Fixtures -------------------------------------------------------------------
--
-- A consumer, funded by a $5 top-up and the grant it earns, and a provider with a
-- 10-cent service, 1,050 credits with the fee. Three paid calls: one
-- abandoned an hour ago, one still in flight, one settled.

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-000000000001', 'consumer@test.usevaris.com'),
  ('00000000-0000-0000-0000-000000000002', 'provider@test.usevaris.com');

create temporary table let_fixtures as
select
  (select id from public.owners o
    join public.members m on m.owner_id = o.id
    where m.user_id = '00000000-0000-0000-0000-000000000001') as consumer_owner_id,
  (select id from public.owners o
    join public.members m on m.owner_id = o.id
    where m.user_id = '00000000-0000-0000-0000-000000000002') as provider_owner_id;

select * from public.credit_topup (
  (select consumer_owner_id from let_fixtures), 50000, 'pi_test_expire_stale'
);

insert into public.agents (id, owner_id, name)
select 'var_agnt_testagent00001', consumer_owner_id, 'Test agent' from let_fixtures;

insert into public.services (
  id, owner_id, created_by_user_id, name, slug, status, service_type,
  price_credits, endpoint_url, input_schema, output_schema
)
select
  'var_serv_testservice001',
  provider_owner_id,
  '00000000-0000-0000-0000-000000000002',
  'Test service',
  'test-service',
  'published',
  'tool',
  1000,
  'https://example.test/invoke',
  '{"type":"object"}'::jsonb,
  '{"type":"object"}'::jsonb
from let_fixtures;

create temporary table let_calls as
select
  key,
  (select id from public.begin_invocation (
    'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-' || key, 'req-' || key
  )) as invocation_id
from unnest (array['stale', 'fresh', 'settled']) as key;

select public.hold_invocation_credits (invocation_id) from let_calls;
select public.settle_invocation (invocation_id) from let_calls where key = 'settled';

update public.invocations
set created_at = now() - interval '1 hour'
where id = (select invocation_id from let_calls where key = 'stale');

-- held_at is write-once under transactions_guard_update. Backdating the
-- abandoned hold bypasses the guard for this one statement, as only a test
-- may.
set local session_replication_role = replica;
update public.transactions
set held_at = now() - interval '1 hour'
where invocation_id = (select invocation_id from let_calls where key = 'stale')
  and transaction_type = 'invocation';
set local session_replication_role = origin;

create temporary table let_before as
select available_credits from public.balances
where owner_id = (select consumer_owner_id from let_fixtures);

-- The sweep ------------------------------------------------------------------

select is (
  public.expire_stale_invocations (),
  1,
  'one abandoned invocation is expired'
);

select is (
  (select status || '/' || failure_reason from public.invocations
    where id = (select invocation_id from let_calls where key = 'stale')),
  'failed/timeout',
  'the abandoned invocation fails with timeout'
);

select is (
  (select status from public.transactions
    where invocation_id = (select invocation_id from let_calls where key = 'stale')
      and transaction_type = 'invocation'),
  'failed',
  'the abandoned hold is failed'
);

select ok (
  (select completed_at is not null from public.transactions
    where invocation_id = (select invocation_id from let_calls where key = 'stale')
      and transaction_type = 'invocation'),
  'the failed hold records when it completed'
);

select is (
  (select status from public.transactions
    where invocation_id = (select invocation_id from let_calls where key = 'fresh')
      and transaction_type = 'invocation'),
  'hold',
  'a hold under five minutes old is left alone'
);

select is (
  (select status from public.transactions
    where invocation_id = (select invocation_id from let_calls where key = 'settled')
      and transaction_type = 'invocation'),
  'settled',
  'a settled charge is left alone'
);

select is (
  (select available_credits from public.balances
    where owner_id = (select consumer_owner_id from let_fixtures)),
  (select available_credits + 1050 from let_before),
  'failing the hold returns the whole charge, fee included, to the available balance'
);

select is (
  (select count(*)::integer from public.transactions
    where invocation_id = (select invocation_id from let_calls where key = 'stale')
      and transaction_type = 'earning'),
  0,
  'no earning is written for an abandoned call'
);

select is (
  public.expire_stale_invocations (),
  0,
  'sweeping again is a no-op'
);

select * from finish ();

rollback;
