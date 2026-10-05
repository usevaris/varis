-- supabase/tests/invocation_test.sql
--
-- throws_ok takes (sql, errcode, message, description). The three-argument
-- form reads the second argument as the expected MESSAGE, so passing a
-- description there compares it against the real error text and fails even
-- when the right exception was raised. Every call below uses the four-argument
-- form with an explicit ::text cast, because pgTAP overloads on both text and
-- int4 and an untyped null cannot resolve between them.

begin;

select plan (23);

-- Structure ------------------------------------------------------------------

select has_table ('public', 'invocations', 'invocations table exists');

select col_is_pk ('public', 'invocations', 'id', 'id is the primary key');

select ok (
  (select relrowsecurity from pg_class where oid = 'public.invocations'::regclass),
  'row level security is enabled'
);

select index_is_unique (
  'public', 'invocations', 'invocations_agent_idempotency_key_idx',
  'idempotency keys are unique per agent'
);

select has_function (
  'public', 'begin_invocation',
  array['text', 'text', 'text', 'text'],
  'begin_invocation exists'
);

select has_function (
  'public', 'complete_invocation',
  array['text', 'text', 'text', 'integer', 'timestamptz', 'timestamptz'],
  'complete_invocation exists'
);

select has_function (
  'public', 'expire_stale_invocations',
  array['interval'],
  'expire_stale_invocations exists'
);

-- Fixtures -------------------------------------------------------------------
--
-- One consumer owner with an agent, one provider owner with a published
-- service. Owners come from handle_new_user, so the fixtures exercise the real
-- signup path and owner ids cannot be hardcoded.
--
-- Ids are 4-letter code plus exactly 14 characters. Getting that wrong fails
-- on the format check, not on anything the test is about.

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

-- begin_invocation -----------------------------------------------------------

select is (
  (select status from public.begin_invocation (
    'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-1', 'req-1'
  )),
  'processing',
  'a new invocation starts in processing'
);

select is (
  (select price_credits from public.invocations where request_id = 'req-1'),
  250,
  'the price is snapshotted from the service'
);

select is (
  (select provider_owner_id from public.invocations where request_id = 'req-1'),
  (select provider_owner_id from let_fixtures),
  'the provider owner is denormalised onto the row'
);

-- Replay detection: the caller compares the returned request_id against the
-- one it passed. Different means replay, and the gateway returns the recorded
-- outcome instead of calling the provider again.
select is (
  (select request_id from public.begin_invocation (
    'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-1', 'req-2'
  )),
  'req-1',
  'a replay returns the original row, not the new request id'
);

select is (
  (select count(*)::integer from public.invocations where idempotency_key = 'idem-1'),
  1,
  'a replay does not create a second row'
);

-- The provider is never called for a malformed or unauthorised request, so
-- these raise before any row exists.

select throws_ok (
  $test$ select public.begin_invocation ('var_agnt_nosuchagent001', 'var_serv_testservice001', 'idem-x', 'req-x') $test$,
  'P0002'::text,
  null::text,
  'an unknown agent is rejected'
);

select throws_ok (
  $test$ select public.begin_invocation ('var_agnt_testagent00001', 'var_serv_nosuchsvc0001', 'idem-x', 'req-x') $test$,
  'P0002'::text,
  null::text,
  'an unknown service is rejected'
);

-- complete_invocation --------------------------------------------------------

select is (
  (select status from public.complete_invocation (
    (select id from public.invocations where request_id = 'req-1'),
    'success',
    null,
    200,
    now() - interval '2 seconds',
    now()
  )),
  'success',
  'a processing invocation completes successfully'
);

select isnt (
  (select completed_at from public.invocations where request_id = 'req-1'),
  null,
  'completing stamps completed_at'
);

-- A gateway retry after a dropped connection must not raise.
select is (
  (select status from public.complete_invocation (
    (select id from public.invocations where request_id = 'req-1'), 'success'
  )),
  'success',
  'completing twice with the same status is a safe retry'
);

-- Completing twice with DIFFERENT statuses is a bug, not a retry.
select throws_ok (
  $test$
    select public.complete_invocation (
      (select id from public.invocations where request_id = 'req-1'),
      'failed',
      'provider_error'
    )
  $test$,
  'P0001'::text,
  null::text,
  'completing twice with a different status raises'
);

select throws_ok (
  $test$
    select public.complete_invocation (
      (select id from public.invocations where request_id = 'req-1'), 'processing'
    )
  $test$,
  '22023'::text,
  null::text,
  'processing is not a terminal status'
);

-- A failed row must state why. Enforced by the table, not the function.

select throws_ok (
  $test$
    update public.invocations
    set status = 'failed', failure_reason = null, completed_at = now()
    where request_id = 'req-1'
  $test$,
  '23514'::text,
  null::text,
  'a failed row without a failure reason violates the pairing check'
);

-- expire_stale_invocations ---------------------------------------------------
--
-- A crash between begin_invocation and complete_invocation leaves a row in
-- processing forever. Without this sweeper, weekend 5 turns that into a hold
-- pinned against a real balance.

select public.begin_invocation (
  'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-stale', 'req-stale'
);

update public.invocations
set created_at = now() - interval '1 hour'
where request_id = 'req-stale';

select is (
  public.expire_stale_invocations ('00:05:00'),
  1,
  'one abandoned invocation is expired'
);

select is (
  (select failure_reason from public.invocations where request_id = 'req-stale'),
  'timeout',
  'an expired invocation fails with timeout'
);

select is (
  public.expire_stale_invocations ('00:05:00'),
  0,
  'expiring again is a no-op'
);

select * from finish ();

rollback;