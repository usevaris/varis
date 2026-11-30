-- supabase/tests/invocation_test.sql
--
-- throws_ok takes (sql, errcode, message, description). The three-argument
-- form reads the second argument as the expected MESSAGE, so passing a
-- description there compares it against the real error text and fails even
-- when the right exception was raised. Every call below uses the four-argument
-- form with an explicit ::text cast, because pgTAP overloads on both text and
-- int4 and an untyped null cannot resolve between them.

begin;

select plan (61);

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
  array['text', 'text', 'text', 'text', 'text'],
  'begin_invocation exists'
);

select has_function (
  'public', 'find_invocation_by_key',
  array['text', 'text'],
  'find_invocation_by_key exists'
);

select has_function (
  'public', 'finish_invocation',
  array['text', 'text', 'text', 'integer', 'timestamptz', 'timestamptz', 'text', 'smallint', 'boolean', 'boolean'],
  'finish_invocation exists'
);

select has_function (
  'public', 'read_invocation_output', array['text'], 'read_invocation_output exists'
);

select has_function (
  'public', 'prune_invocation_data', array[]::text[], 'prune_invocation_data exists'
);

select ok (
  not has_function_privilege ('service_role', 'public.settle_invocation(text)', 'execute')
  and not has_function_privilege ('service_role', 'public.fail_invocation_credits(text)', 'execute')
  and not has_function_privilege (
    'service_role',
    'public.complete_invocation(text, text, text, integer, timestamptz, timestamptz)',
    'execute'
  ),
  'the gateway can only end a call through finish_invocation'
);

select ok (
  not has_function_privilege (
    'service_role', 'public.hold_invocation_credits(text)', 'execute'
  ),
  'the gateway cannot hold credits outside begin_invocation'
);

select has_function (
  'public', 'complete_invocation',
  array['text', 'text', 'text', 'integer', 'timestamptz', 'timestamptz'],
  'complete_invocation exists'
);

select has_function (
  'public', 'expire_stale_invocations',
  array[]::text[],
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
  ('00000000-0000-0000-0000-000000000002', 'provider@test.usevaris.com'),
  ('00000000-0000-0000-0000-000000000003', 'broke@test.usevaris.com');

create temporary table let_fixtures as
select
  (select id from public.owners o
    join public.members m on m.owner_id = o.id
    where m.user_id = '00000000-0000-0000-0000-000000000001') as consumer_owner_id,
  (select id from public.owners o
    join public.members m on m.owner_id = o.id
    where m.user_id = '00000000-0000-0000-0000-000000000002') as provider_owner_id,
  (select id from public.owners o
    join public.members m on m.owner_id = o.id
    where m.user_id = '00000000-0000-0000-0000-000000000003') as broke_owner_id;

-- begin_invocation holds the credits, so the consumer needs a balance. The
-- broke owner has none.
select * from public.credit_topup (
  (select consumer_owner_id from let_fixtures), 100000, 'pi_test_invocation'
);

insert into public.agents (id, owner_id, name)
select 'var_agnt_testagent00001', consumer_owner_id, 'Test agent' from let_fixtures
union all
select 'var_agnt_brokeagent0001', broke_owner_id, 'Broke agent' from let_fixtures;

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

insert into public.services (
  id, owner_id, created_by_user_id, name, slug, status, service_type,
  price_credits, endpoint_url, input_schema, output_schema
)
select
  s.id, provider_owner_id, '00000000-0000-0000-0000-000000000002',
  s.name, s.slug, 'published', 'tool', s.price_credits,
  'https://example.test/invoke', '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb
from let_fixtures,
  (values
    ('var_serv_otherservice01', 'Other service', 'other-service', 250),
    ('var_serv_freeservice001', 'Free service', 'free-service', 0)
  ) as s (id, name, slug, price_credits);

-- begin_invocation -----------------------------------------------------------

select is (
  (select status from public.begin_invocation (
    'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-1', 'req-1', 'hash-a'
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
-- The second call also proves the conflict clause matches the partial
-- unique index: without its where, this raises 42P10 instead.
select is (
  (select request_id from public.begin_invocation (
    'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-1', 'req-2', 'hash-a'
  )),
  'req-1',
  'a replay returns the original row, not the new request id'
);

select is (
  (select count(*)::integer from public.invocations where idempotency_key = 'idem-1'),
  1,
  'a replay does not create a second row'
);

-- The hold is part of beginning: one hold for the new row, none for the
-- replay.
select is (
  (select row (count (*), min (status), min (credits))::text
    from public.transactions
    where invocation_id = (select id from public.invocations where request_id = 'req-1')),
  row (1, 'hold'::text, -256)::text,
  'a new paid invocation holds its price plus the 2.5% buyer fee, rounded down, once'
);

-- Same key, different input or service: the agent's bug, never a replay.

select throws_ok (
  $test$ select public.begin_invocation ('var_agnt_testagent00001', 'var_serv_testservice001', 'idem-1', 'req-3', 'hash-b') $test$,
  '23505'::text,
  'idempotency_key_reuse'::text,
  'the same key with a different input is rejected'
);

select throws_ok (
  $test$ select public.begin_invocation ('var_agnt_testagent00001', 'var_serv_otherservice01', 'idem-1', 'req-3', 'hash-a') $test$,
  '23505'::text,
  'idempotency_key_reuse'::text,
  'the same key with a different service is rejected'
);

-- A row from before the fingerprint has no hash and matches any input.
select public.begin_invocation (
  'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-legacy', 'req-legacy', null
);

select is (
  (select request_id from public.begin_invocation (
    'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-legacy', 'req-legacy-2', 'hash-c'
  )),
  'req-legacy',
  'a row without a stored hash replays for any input'
);

-- A failed hold leaves nothing behind, so a retry after a top-up starts
-- clean.

select throws_ok (
  $test$ select public.begin_invocation ('var_agnt_brokeagent0001', 'var_serv_testservice001', 'idem-broke', 'req-broke', 'hash-a') $test$,
  '22023'::text,
  'insufficient_funds'::text,
  'an unfunded call raises insufficient_funds'
);

select is (
  (select count (*)::integer from public.invocations where agent_id = 'var_agnt_brokeagent0001'),
  0,
  'and the invocation row is rolled back with the hold'
);

select is (
  (select status from public.begin_invocation (
    'var_agnt_brokeagent0001', 'var_serv_freeservice001', 'idem-broke-free', 'req-broke-free', 'hash-a'
  )),
  'processing',
  'a free service needs no balance'
);

select is (
  (select count (*)::integer from public.transactions
    where invocation_id = (select id from public.invocations where request_id = 'req-broke-free')),
  0,
  'and writes no transaction row'
);

-- find_invocation_by_key -----------------------------------------------------

select is (
  (select request_id from public.find_invocation_by_key ('var_agnt_testagent00001', 'idem-1')),
  'req-1',
  'find_invocation_by_key returns the row for a live key'
);

select is (
  (select count (*)::integer from public.find_invocation_by_key ('var_agnt_testagent00001', 'idem-none')),
  0,
  'and no row for an unused key'
);

-- The provider is never called for a malformed or unauthorised request, so
-- these raise before any row exists.

select throws_ok (
  $test$ select public.begin_invocation ('var_agnt_nosuchagent001', 'var_serv_testservice001', 'idem-x', 'req-x', null) $test$,
  'P0002'::text,
  null::text,
  'an unknown agent is rejected'
);

select throws_ok (
  $test$ select public.begin_invocation ('var_agnt_testagent00001', 'var_serv_nosuchsvc0001', 'idem-x', 'req-x', null) $test$,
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

-- finish_invocation ----------------------------------------------------------

select public.begin_invocation (
  'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-finish', 'req-finish', 'hash-a'
);

select is (
  (select status from public.finish_invocation (
    (select id from public.invocations where request_id = 'req-finish'),
    'success', null, 200, now() - interval '2 seconds', now(),
    'ciphertext-finish', 1::smallint, false, true
  )),
  'success',
  'a success finishes the row'
);

select ok (
  (select output_stored from public.invocations where request_id = 'req-finish'),
  'and marks its output stored'
);

select is (
  (select array_agg (t.transaction_type || ':' || t.status order by t.transaction_type)
    from public.transactions as t
    where t.invocation_id = (select id from public.invocations where request_id = 'req-finish')),
  array['earning:settled', 'invocation:settled'],
  'and writes exactly one settlement and one earning'
);

select is (
  (select o.expires_at from private.invocation_outputs as o
    where o.invocation_id = (select id from public.invocations where request_id = 'req-finish')),
  now() + interval '24 hours',
  'and keeps an output nobody has read for 24 hours'
);

select is (
  (select row (ciphertext, key_version)::text from public.read_invocation_output (
    (select id from public.invocations where request_id = 'req-finish')
  )),
  row ('ciphertext-finish'::text, 1::smallint)::text,
  'read_invocation_output returns the stored output'
);

select is (
  (select row (o.read_at, o.expires_at)::text from private.invocation_outputs as o
    where o.invocation_id = (select id from public.invocations where request_id = 'req-finish')),
  row (now(), now() + interval '1 hour')::text,
  'and the first read cuts its life to an hour'
);

select public.begin_invocation (
  'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-delivered', 'req-delivered', 'hash-a'
);

select public.finish_invocation (
  (select id from public.invocations where request_id = 'req-delivered'),
  'success', null, 200, now(), now(), 'ciphertext-delivered', 1::smallint, true, true
);

select is (
  (select row (o.read_at, o.expires_at)::text from private.invocation_outputs as o
    where o.invocation_id = (select id from public.invocations where request_id = 'req-delivered')),
  row (now(), now() + interval '1 hour')::text,
  'an output returned as it is stored counts as read, and is kept an hour'
);

-- A duplicate, or the loser of a race, changes nothing.
select is (
  (select status from public.finish_invocation (
    (select id from public.invocations where request_id = 'req-finish'),
    'failed', 'timeout', null, null, null, null, null, false, false
  )),
  'success',
  'finishing again returns the row unchanged'
);

select is (
  (select count (*)::integer from public.transactions
    where invocation_id = (select id from public.invocations where request_id = 'req-finish')),
  2,
  'and writes no transaction'
);

-- A provider that accepted the call before answering: its answer isn't the
-- result unless it's a failure.

select public.begin_invocation (
  'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-accepted', 'req-accepted', 'hash-a'
);

update public.invocations
set provider_accepted_at = now()
where request_id = 'req-accepted';

select is (
  (select status from public.finish_invocation (
    (select id from public.invocations where request_id = 'req-accepted'),
    'success', null, 200, now(), now(), 'ciphertext-queued', 1::smallint, false, true
  )),
  'processing',
  'an accepted call keeps running when the route answers 2xx'
);

select is (
  (select row (t.status, (select count (*) from private.invocation_outputs as o
      where o.invocation_id = t.invocation_id))::text
    from public.transactions as t
    where t.invocation_id = (select id from public.invocations where request_id = 'req-accepted')),
  row ('hold'::text, 0::bigint)::text,
  'with its hold open and nothing stored'
);

select is (
  (select row (status, failure_reason)::text from public.finish_invocation (
    (select id from public.invocations where request_id = 'req-accepted'),
    'failed', 'provider_error', 500, now(), now(), null, null, false, false
  )),
  row ('failed'::text, 'provider_error'::text)::text,
  'but a failing answer ends it'
);

select is (
  (select status from public.transactions
    where invocation_id = (select id from public.invocations where request_id = 'req-accepted')),
  'failed',
  'and releases the hold'
);

-- Expiry and pruning ---------------------------------------------------------

update private.invocation_outputs
set expires_at = now() - interval '1 second'
where invocation_id = (select id from public.invocations where request_id = 'req-finish');

select is (
  (select count (*)::integer from public.read_invocation_output (
    (select id from public.invocations where request_id = 'req-finish')
  )),
  0,
  'an expired output is no longer returned'
);

update public.invocations
set completed_at = now() - interval '49 hours'
where request_id = 'req-accepted';

select cmp_ok (
  public.prune_invocation_data (), '>=', 2,
  'the pruner reports what it touched'
);

select is (
  (select count (*)::integer from private.invocation_outputs as o
    where o.invocation_id = (select id from public.invocations where request_id = 'req-finish')),
  0,
  'the pruner deletes the expired output'
);

select is (
  (select idempotency_key from public.invocations where request_id = 'req-accepted'),
  null::text,
  'and releases a key 48 hours past its call'
);

select is (
  (select idempotency_key from public.invocations where request_id = 'req-finish'),
  'idem-finish',
  'but keeps a recent key'
);

-- Key release ----------------------------------------------------------------
--
-- A key is reserved for 48 hours after its invocation finishes. req-1
-- finished above; move that back past the window. req-legacy fails with the
-- reason the gateway records for its own faults.

select public.complete_invocation (
  (select id from public.invocations where request_id = 'req-legacy'), 'failed', 'gateway_error'
);

select is (
  (select failure_reason from public.invocations where request_id = 'req-legacy'),
  'gateway_error',
  'gateway_error is a recorded failure reason'
);

update public.invocations
set completed_at = now() - interval '49 hours'
where request_id = 'req-1';

select is (
  (select count (*)::integer from public.find_invocation_by_key ('var_agnt_testagent00001', 'idem-1')),
  0,
  'a key 48 hours past its invocation counts as released'
);

select is (
  (select request_id from public.begin_invocation (
    'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-1', 'req-reused', 'hash-b'
  )),
  'req-reused',
  'a released key starts a new invocation, whatever its input'
);

select is (
  (select idempotency_key from public.invocations where request_id = 'req-1'),
  null::text,
  'and the old row gives up the key'
);

-- expire_stale_invocations ---------------------------------------------------
--
-- A crash between begin_invocation and finish_invocation leaves a row in
-- processing forever, with its hold pinned against a real balance.
-- expire_stale_invocations_test.sql covers the other cases.

select public.begin_invocation (
  'var_agnt_testagent00001', 'var_serv_testservice001', 'idem-stale', 'req-stale', 'hash-a'
);

update public.invocations
set created_at = now() - interval '1 hour'
where request_id = 'req-stale';

select is (
  public.expire_stale_invocations (),
  1,
  'one abandoned invocation is expired'
);

select is (
  (select failure_reason from public.invocations where request_id = 'req-stale'),
  'timeout',
  'an expired invocation fails with timeout'
);

select is (
  public.expire_stale_invocations (),
  0,
  'expiring again is a no-op'
);

select * from finish ();

rollback;