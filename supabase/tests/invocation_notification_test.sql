-- supabase/tests/invocation_notification_test.sql
--
-- The pieces an accepted call lives on: its notification token, acceptance,
-- progress, and the limits on what a provider can write. throws_ok uses the
-- four-argument form, as in invocation_test.sql.

begin;

select plan (29);

-- Structure ------------------------------------------------------------------

select has_table (
  'private', 'invocation_notification_tokens', 'invocation_notification_tokens exists'
);

select ok (
  (select relrowsecurity from pg_class
    where oid = 'private.invocation_notification_tokens'::regclass),
  'row level security is enabled on the tokens'
);

select ok (
  has_function_privilege ('service_role', 'public.issue_invocation_notification_token(text)', 'execute')
  and has_function_privilege ('service_role', 'public.authenticate_invocation_notification(text, text)', 'execute')
  and has_function_privilege ('service_role', 'public.accept_invocation(text, timestamptz, text)', 'execute')
  and has_function_privilege ('service_role', 'public.record_invocation_progress(text, smallint, timestamptz, text)', 'execute'),
  'the gateway can run every lifecycle function'
);

-- Fixtures -------------------------------------------------------------------
--
-- A funded consumer with an agent, and a provider with a 10-cent service.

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
  (select consumer_owner_id from let_fixtures), 50000, 'pi_test_notifications'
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
from unnest (array['a', 'b']) as key;

create function pg_temp.call (arg_key text) returns text
language sql as $$
  select invocation_id from let_calls where key = arg_key;
$$;

create temporary table let_tokens as
select key, public.issue_invocation_notification_token (invocation_id) as token
from let_calls;

create function pg_temp.token (arg_key text) returns text
language sql as $$
  select token from let_tokens where key = arg_key;
$$;

-- Tokens ---------------------------------------------------------------------

select ok (
  (select bool_and (token ~ '^var_nt_[0-9A-Za-z]{40}$') from let_tokens),
  'a token is var_nt_ and 40 characters'
);

select is (
  (select token_hash from private.invocation_notification_tokens
    where invocation_id = pg_temp.call ('a')),
  private.hash_secret (pg_temp.token ('a')),
  'only the hash is stored'
);

select is (
  (select expires_at from private.invocation_notification_tokens
    where invocation_id = pg_temp.call ('a')),
  (select deadline_at + interval '1 hour' from public.invocations
    where id = pg_temp.call ('a')),
  'a token is valid until an hour past the deadline'
);

select ok (
  (select deadline_at between now() + interval '23 hours 59 minutes'
      and now() + interval '24 hours'
    from public.invocations where id = pg_temp.call ('a')),
  'the deadline is 24 hours after the call begins'
);

select is (
  (select id from public.authenticate_invocation_notification (
    pg_temp.call ('a'), private.hash_secret (pg_temp.token ('a'))
  )),
  pg_temp.call ('a'),
  'the right token authenticates its invocation'
);

select is (
  (select count(*)::integer from public.authenticate_invocation_notification (
    pg_temp.call ('a'), private.hash_secret ('var_nt_' || repeat ('x', 40))
  )),
  0,
  'a wrong token is refused'
);

select is (
  (select count(*)::integer from public.authenticate_invocation_notification (
    pg_temp.call ('a'), private.hash_secret (pg_temp.token ('b'))
  )),
  0,
  'another invocation''s token is refused'
);

update private.invocation_notification_tokens
set expires_at = now() - interval '1 second'
where invocation_id = pg_temp.call ('b');

select is (
  (select count(*)::integer from public.authenticate_invocation_notification (
    pg_temp.call ('b'), private.hash_secret (pg_temp.token ('b'))
  )),
  0,
  'an expired token is refused'
);

select throws_ok (
  format ('select public.issue_invocation_notification_token (%L)', pg_temp.call ('a')),
  '23505'::text,
  null::text,
  'an invocation gets one token'
);

-- Acceptance -----------------------------------------------------------------

select is (
  (select provider_message from public.accept_invocation (
    pg_temp.call ('a'), now() + interval '10 minutes', 'Queued'
  )),
  'Queued',
  'accepting records the provider''s message'
);

select ok (
  (select provider_accepted_at is not null
      and last_provider_notification_at = provider_accepted_at
      and estimated_completion_at > now()
    from public.invocations where id = pg_temp.call ('a')),
  'accepting stamps the acceptance, the first notification, and the ETA'
);

select is (
  (select provider_message from public.accept_invocation (
    pg_temp.call ('a'), null, 'Again'
  )),
  'Queued',
  'a second acceptance changes nothing'
);

select is (
  (select status from public.finish_invocation (
    pg_temp.call ('a'), 'success', null, 200, now(), now(), null, null, true, true
  )),
  'processing',
  'once accepted, the route''s own answer is not the result'
);

-- Progress -------------------------------------------------------------------

select is (
  (select progress_percent || '/' || provider_message
    from public.record_invocation_progress (pg_temp.call ('a'), 40::smallint, null, null)),
  '40/Queued',
  'progress overwrites only the fields it sends'
);

select is (
  (select provider_message
    from public.record_invocation_progress (pg_temp.call ('a'), null, null, 'Rendering')),
  'Rendering',
  'a new message replaces the last one'
);

select is (
  (select progress_percent
    from public.record_invocation_progress (pg_temp.call ('a'), null, null, null)),
  40::smallint,
  'a bare notification keeps the last progress'
);

update public.invocations
set provider_accepted_at = null, last_provider_notification_at = null
where id = pg_temp.call ('b');

select ok (
  (select provider_accepted_at is not null
    from public.record_invocation_progress (pg_temp.call ('b'), null, null, null)),
  'a notification for a call nobody accepted accepts it'
);

select throws_ok (
  format (
    'select public.record_invocation_progress (%L, 101::smallint, null, null)',
    pg_temp.call ('a')
  ),
  '23514'::text,
  null::text,
  'progress over 100 is refused'
);

select throws_ok (
  format (
    'select public.record_invocation_progress (%L, null, null, %L)',
    pg_temp.call ('a'), repeat ('x', 161)
  ),
  '23514'::text,
  null::text,
  'a message over 160 characters is refused'
);

-- Finishing ------------------------------------------------------------------

select is (
  (select status from public.finish_invocation (
    pg_temp.call ('a'), 'success', null, null, null, null, null, null, false, false
  )),
  'success',
  'a completion ends the accepted call'
);

select ok (
  (select expires_at <= now() + interval '1 hour'
    from private.invocation_notification_tokens
    where invocation_id = pg_temp.call ('a')),
  'finishing leaves the token an hour'
);

select is (
  (select progress_percent || '/' || status
    from public.record_invocation_progress (pg_temp.call ('a'), 90::smallint, null, null)),
  '40/success',
  'a report after the call ended changes nothing'
);

select is (
  (select status from public.accept_invocation (pg_temp.call ('a'), null, null)),
  'success',
  'accepting a finished call returns it as it is'
);

select is (
  (select status || '/' || failure_reason from public.finish_invocation (
    pg_temp.call ('b'), 'failed', 'output_too_large', null, null, now(), null, null, false, false
  )),
  'failed/output_too_large',
  'an output too large to deliver fails the call'
);

-- Pruning --------------------------------------------------------------------

select ok (
  public.prune_invocation_data () >= 1,
  'the pruner runs'
);

select is (
  (select count(*)::integer from private.invocation_notification_tokens
    where invocation_id = pg_temp.call ('b')),
  0,
  'the pruner deletes an expired token'
);

select * from finish ();

rollback;
