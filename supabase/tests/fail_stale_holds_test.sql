-- supabase/tests/fail_stale_holds_test.sql
--
-- private.fail_stale_holds releases invocation holds the gateway abandoned:
-- open for five minutes or more, never settled. Failing the hold is the
-- release, so the owner's available balance recovers and no earning appears.

begin;

select plan (10);

select has_function (
  'private', 'fail_stale_holds', array['interval'],
  'fail_stale_holds exists'
);

select ok (
  not has_function_privilege ('service_role', 'private.fail_stale_holds(interval)', 'execute'),
  'service_role cannot run the sweeper; only pg_cron, as postgres, does'
);

-- Fixtures -------------------------------------------------------------------
--
-- A consumer, funded by the 50,000-credit signup grant, and a provider with a
-- 250-credit service. Three paid calls: one abandoned an hour ago, one still
-- in flight, one settled.

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-000000000001', 'consumer@test.varis.my'),
  ('00000000-0000-0000-0000-000000000002', 'provider@test.varis.my');

create temporary table let_fixtures as
select
  (select id from public.owners o
    join public.members m on m.owner_id = o.id
    where m.user_id = '00000000-0000-0000-0000-000000000001') as consumer_owner_id,
  (select id from public.owners o
    join public.members m on m.owner_id = o.id
    where m.user_id = '00000000-0000-0000-0000-000000000002') as provider_owner_id;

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
  250,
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
  private.fail_stale_holds (),
  1,
  'one abandoned hold is failed'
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
  (select available_credits + 250 from let_before),
  'failing the hold returns its credits to the available balance'
);

select is (
  (select count(*)::integer from public.transactions
    where invocation_id = (select invocation_id from let_calls where key = 'stale')
      and transaction_type = 'earning'),
  0,
  'no earning is written for an abandoned call'
);

select is (
  private.fail_stale_holds (),
  0,
  'sweeping again is a no-op'
);

select * from finish ();

rollback;
