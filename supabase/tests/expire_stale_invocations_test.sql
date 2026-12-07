-- supabase/tests/expire_stale_invocations_test.sql
--
-- expire_stale_invocations fails every call that can no longer finish and
-- releases its hold, through the invocation, never by the hold's age:
--
--   abandoned   never accepted, five minutes old         timeout
--   silent      accepted, no report for 300 seconds      provider_stopped_reporting
--   overdue     still running past deadline_at           deadline_exceeded
--
-- A call accepted and still reporting is left alone, however long it has run.
-- invocation_test.sql covers an abandoned call with no hold.

begin;

select plan (18);

select ok (
  not has_function_privilege ('authenticated', 'public.expire_stale_invocations()', 'execute'),
  'signed-in users cannot run the sweeper'
);

-- Fixtures -------------------------------------------------------------------
--
-- A consumer, funded by a $5 top-up, and a provider with a 10-cent service,
-- 1,025 credits with the buyer fee. Six paid calls:
--
--   stale     never accepted, an hour old
--   fresh     never accepted, just begun
--   silent    accepted 20 minutes ago, last report 10 minutes ago
--   working   accepted 20 minutes ago, reported a minute ago
--   overdue   accepted, reported a minute ago, past its deadline
--   settled   finished and paid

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
    'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-' || key, 'req-' || key, null
  )) as invocation_id
from unnest (array['stale', 'fresh', 'silent', 'working', 'overdue', 'settled']) as key;

select public.issue_invocation_notification_token (invocation_id) from let_calls;

select public.finish_invocation (
  invocation_id, 'success', null, 200, now(), now(), null, null, true, false
)
from let_calls where key = 'settled';

update public.invocations
set created_at = now() - interval '1 hour'
where id = (select invocation_id from let_calls where key = 'stale');

update public.invocations
set created_at = now() - interval '20 minutes',
    provider_accepted_at = now() - interval '20 minutes',
    last_provider_notification_at = case
      when id = (select invocation_id from let_calls where key = 'silent')
        then now() - interval '10 minutes'
      else now() - interval '1 minute'
    end
where id in (
  select invocation_id from let_calls where key in ('silent', 'working', 'overdue')
);

update public.invocations
set deadline_at = now() - interval '1 second'
where id = (select invocation_id from let_calls where key = 'overdue');

create temporary table let_before as
select available_credits from public.balances
where owner_id = (select consumer_owner_id from let_fixtures);

create function pg_temp.outcome (arg_key text) returns text
language sql as $$
  select status || coalesce ('/' || failure_reason, '')
  from public.invocations
  where id = (select invocation_id from let_calls where key = arg_key);
$$;

create function pg_temp.hold_status (arg_key text) returns text
language sql as $$
  select status from public.transactions
  where invocation_id = (select invocation_id from let_calls where key = arg_key)
    and transaction_type = 'invocation';
$$;

-- The sweep ------------------------------------------------------------------

select is (public.expire_stale_invocations (), 3, 'three invocations are expired');

select is (pg_temp.outcome ('stale'), 'failed/timeout',
  'a call never accepted fails with timeout after five minutes');
select is (pg_temp.outcome ('silent'), 'failed/provider_stopped_reporting',
  'an accepted call silent for 300 seconds fails with provider_stopped_reporting');
select is (pg_temp.outcome ('overdue'), 'failed/deadline_exceeded',
  'a call past its deadline fails with deadline_exceeded, however recently it reported');
select is (pg_temp.outcome ('fresh'), 'processing',
  'a call under five minutes old is left alone');
select is (pg_temp.outcome ('working'), 'processing',
  'an accepted call that is still reporting is left alone');

select is (pg_temp.hold_status ('stale'), 'failed', 'the abandoned hold is released');
select is (pg_temp.hold_status ('silent'), 'failed', 'the silent hold is released');
select is (pg_temp.hold_status ('overdue'), 'failed', 'the overdue hold is released');
select is (pg_temp.hold_status ('working'), 'hold',
  'a running job keeps its hold, though it is older than five minutes');
select is (pg_temp.hold_status ('settled'), 'settled', 'a settled charge is left alone');

select is (
  (select available_credits from public.balances
    where owner_id = (select consumer_owner_id from let_fixtures)),
  (select available_credits + 3 * 1025 from let_before),
  'each release returns the whole charge, fee included, to the available balance'
);

select is (
  (select count(*)::integer from public.transactions
    where invocation_id in (
      select invocation_id from let_calls where key in ('stale', 'silent', 'overdue')
    )
      and transaction_type = 'earning'),
  0,
  'no earning is written for an expired call'
);

select ok (
  (select bool_and (t.expires_at <= now() + interval '1 hour')
    from private.invocation_notification_tokens as t
    where t.invocation_id in (
      select invocation_id from let_calls where key in ('stale', 'silent', 'overdue')
    )),
  'an expired call''s notification token has at most an hour left'
);

select ok (
  (select t.expires_at > now() + interval '23 hours'
    from private.invocation_notification_tokens as t
    where t.invocation_id = (select invocation_id from let_calls where key = 'working')),
  'a running call''s token keeps its full life'
);

select is (
  (select failure_reason from public.invocations
    where id = (select invocation_id from let_calls where key = 'silent')),
  'provider_stopped_reporting',
  'a late report after expiry changes nothing'
) from public.record_invocation_progress (
  (select invocation_id from let_calls where key = 'silent'), 50::smallint, null, null
);

select is (public.expire_stale_invocations (), 0, 'sweeping again is a no-op');

select * from finish ();

rollback;
