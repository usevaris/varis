-- supabase/tests/github_test.sql
--
-- The GitHub publishing app's tables and functions: connecting an
-- installation to an owner, installation events, and a push's life from
-- record to finish, including the lease that keeps two runs apart and the
-- check the retry schedule makes.

begin;

-- Recount when you add or remove a test:
--   grep -cE '^select (has_|col_|is\(|isnt\(|ok\(|matches\(|throws_ok\(|lives_ok\(|results_eq\()' github_test.sql
select plan(55);

-- Fixtures ------------------------------------------------------------------

-- Ada and Grace each sign up, and each gets an owner of their own.
insert into auth.users (id, email) values
  ('b0000000-0000-0000-0000-000000000001', 'ada@example.test'),
  ('b0000000-0000-0000-0000-000000000002', 'grace@example.test');

create temporary table t_owner on commit drop as
select m.user_id, m.owner_id
from public.members as m
where m.user_id in ('b0000000-0000-0000-0000-000000000001',
                    'b0000000-0000-0000-0000-000000000002');

-- Structure -----------------------------------------------------------------

select has_table('public', 'github_installations', 'github_installations exists');
select has_table('public', 'github_deliveries', 'github_deliveries exists');

select ok(
  (select relrowsecurity from pg_class where oid = 'public.github_installations'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.github_deliveries'::regclass),
  'RLS is on for both tables'
);

select ok(
  not has_function_privilege('authenticated',
    'public.connect_github_installation(bigint, text, uuid, bigint, text, text)', 'execute')
  and not has_function_privilege('anon',
    'public.record_github_delivery(text, bigint, bigint, text, text, text, bigint, text)', 'execute')
  and not has_function_privilege('authenticated',
    'public.claim_github_delivery(text, integer)', 'execute')
  and has_function_privilege('service_role',
    'public.claim_github_delivery(text, integer)', 'execute'),
  'the GitHub functions are service_role only'
);

select ok(
  not has_function_privilege('service_role', 'private.has_github_deliveries_due()', 'execute'),
  'only the database itself asks whether deliveries are due'
);

-- connect_github_installation ------------------------------------------------

select throws_ok(
  $$select public.connect_github_installation(
      5001,
      (select owner_id from t_owner where user_id = 'b0000000-0000-0000-0000-000000000002'),
      'b0000000-0000-0000-0000-000000000001', 9001, 'ada', 'User')$$,
  '42501', 'not_a_member',
  'a user cannot connect an installation to an owner they are not a member of'
);

select is(
  public.connect_github_installation(
    5001,
    (select owner_id from t_owner where user_id = 'b0000000-0000-0000-0000-000000000001'),
    'b0000000-0000-0000-0000-000000000001', 9001, 'ada', 'User'),
  'connected',
  'a member connects an installation'
);

select is(
  (select connected_by_user_id from public.github_installations where id = 5001),
  'b0000000-0000-0000-0000-000000000001'::uuid,
  'the connecting member is recorded'
);

select is(
  public.connect_github_installation(
    5001,
    (select owner_id from t_owner where user_id = 'b0000000-0000-0000-0000-000000000001'),
    'b0000000-0000-0000-0000-000000000001', 9001, 'ada-renamed', 'User'),
  'already_connected',
  'connecting again is not an error'
);

select is(
  (select account_login from public.github_installations where id = 5001),
  'ada-renamed',
  'connecting again refreshes the account login'
);

select throws_ok(
  $$select public.connect_github_installation(
      5001,
      (select owner_id from t_owner where user_id = 'b0000000-0000-0000-0000-000000000002'),
      'b0000000-0000-0000-0000-000000000002', 9001, 'ada', 'User')$$,
  '23505', 'installation_taken',
  'another owner cannot take a connected installation'
);

select throws_ok(
  $$select public.connect_github_installation(
      5002,
      (select owner_id from t_owner where user_id = 'b0000000-0000-0000-0000-000000000002'),
      'b0000000-0000-0000-0000-000000000002', 9002, 'grace', 'Team')$$,
  '23514', null,
  'the account type is User or Organization'
);

select is(
  public.connect_github_installation(
    5002,
    (select owner_id from t_owner where user_id = 'b0000000-0000-0000-0000-000000000002'),
    'b0000000-0000-0000-0000-000000000002', 9002, 'hopper-labs', 'Organization'),
  'connected',
  'an organisation account connects too'
);

-- RLS: each member sees only their owner's installations.
set local role authenticated;
set local request.jwt.claims to '{"sub":"b0000000-0000-0000-0000-000000000001","role":"authenticated"}';

select results_eq(
  'select id from public.github_installations order by id',
  array[5001::bigint],
  'a member sees their own owner''s installations and no one else''s'
);

select throws_ok(
  $$insert into public.github_installations
      (id, owner_id, connected_by_user_id, account_id, account_login, account_type)
    values (5003, 'var_ownr_AAAAAAAAAAAAAA',
            'b0000000-0000-0000-0000-000000000001', 9003, 'ada', 'User')$$,
  '42501', null,
  'a member cannot insert an installation from the browser'
);

reset role;

-- record_github_installation_event --------------------------------------------

select is(
  public.record_github_installation_event(9999, 'deleted'),
  false,
  'an event for an installation no owner connected changes nothing'
);

select throws_ok(
  $$select public.record_github_installation_event(5002, 'created')$$,
  '22023', 'invalid_installation_action',
  'only deleted, suspend, and unsuspend are recorded'
);

select is(public.record_github_installation_event(5002, 'suspend'), true,
  'a suspension of a connected installation is recorded');

select ok(
  (select suspended_at is not null from public.github_installations where id = 5002),
  'a suspended installation has suspended_at'
);

-- record_github_delivery ------------------------------------------------------

select is(
  public.record_github_delivery(
    'd-suspended', 5002, 7002, 'hopper-labs/skills',
    repeat('b', 40), 'refs/heads/main', 1002, 'grace'),
  'not_connected',
  'a push to a suspended installation is not recorded'
);

select is(public.record_github_installation_event(5002, 'unsuspend'), true,
  'an unsuspension is recorded');

select ok(
  (select suspended_at is null from public.github_installations where id = 5002),
  'unsuspending clears suspended_at'
);

select is(
  public.record_github_delivery(
    'd-unknown', 9999, 7009, 'someone/skills',
    repeat('c', 40), 'refs/heads/main', 1009, 'someone'),
  'not_connected',
  'a push to an installation no owner connected is not recorded'
);

select is(
  public.record_github_delivery(
    'd-1', 5001, 7001, 'ada/skills',
    repeat('a', 40), 'refs/heads/main', 1001, 'ada'),
  'recorded',
  'a push to a connected installation is recorded'
);

select is(
  (select owner_id from public.github_deliveries where id = 'd-1'),
  (select owner_id from t_owner where user_id = 'b0000000-0000-0000-0000-000000000001'),
  'the delivery belongs to the installation''s owner'
);

select is(
  public.record_github_delivery(
    'd-1', 5001, 7001, 'ada/skills',
    repeat('a', 40), 'refs/heads/main', 1001, 'ada'),
  'duplicate',
  'a redelivery is recognised by its delivery ID'
);

select throws_ok(
  $$select public.record_github_delivery(
      'd-bad-sha', 5001, 7001, 'ada/skills',
      'not-a-sha', 'refs/heads/main', 1001, 'ada')$$,
  '23514', null,
  'the head SHA must be a full SHA-1 or SHA-256'
);

-- claim_github_delivery -------------------------------------------------------

create temporary table t_claim on commit drop as
select * from public.claim_github_delivery('d-1', 300);

select is((select count(*)::integer from t_claim), 1, 'a pending delivery can be claimed');

select is((select attempts from t_claim), 1, 'a claim counts as an attempt');

select is(
  (select owner_name from t_claim),
  (select o.name from public.owners as o
   join t_owner as t on t.owner_id = o.id
   where t.user_id = 'b0000000-0000-0000-0000-000000000001'),
  'the claim carries the owner''s name'
);

select ok(
  (select repository_id = 7001 and ref = 'refs/heads/main' from t_claim),
  'the claim carries the repository ID and ref, for the branch-head check'
);

select is(
  (select connected_by_user_id from t_claim),
  'b0000000-0000-0000-0000-000000000001'::uuid,
  'the claim carries the member who connected the installation'
);

select is(
  (select count(*)::integer from public.claim_github_delivery('d-1', 300)),
  0,
  'a held delivery cannot be claimed by a second run'
);

select throws_ok(
  $$select * from public.claim_github_delivery('d-1', 0)$$,
  '22023', 'invalid_lease',
  'a lease must be at least a second'
);

-- due_github_deliveries and has_github_deliveries_due --------------------------

select is(
  (select count(*)::integer from public.due_github_deliveries(10)),
  0,
  'a held delivery is not due'
);

-- The lease runs out, and the push is old enough for the retry job.
update public.github_deliveries
set locked_until = clock_timestamp() - interval '1 second',
    received_at = now() - interval '2 minutes'
where id = 'd-1';

select results_eq(
  'select * from public.due_github_deliveries(10)',
  array['d-1'],
  'a delivery whose lease ran out is due'
);

select ok(private.has_github_deliveries_due(), 'the retry schedule sees it');

select public.record_github_delivery(
  'd-fresh', 5001, 7001, 'ada/skills',
  repeat('e', 40), 'refs/heads/main', 1001, 'ada');

select results_eq(
  'select * from public.due_github_deliveries(10)',
  array['d-1'],
  'a delivery under 30 seconds old is left to the webhook''s own run'
);

-- set_github_delivery_check_run and record_github_delivery_error ----------------

select public.set_github_delivery_check_run('d-1', 111);
select public.set_github_delivery_check_run('d-1', 222);

select is(
  (select check_run_id from public.github_deliveries where id = 'd-1'),
  111::bigint,
  'the first check run is kept'
);

select public.record_github_delivery_error('d-1', 'GitHub answered 502');

select is(
  (select last_error from public.github_deliveries where id = 'd-1'),
  'GitHub answered 502',
  'a run''s error is noted'
);

select is(
  (select status from public.github_deliveries where id = 'd-1'),
  'pending',
  'an error leaves the delivery pending'
);

-- finish_github_delivery --------------------------------------------------------

select throws_ok(
  $$select public.finish_github_delivery('d-1', 'pending', null, null, null)$$,
  '22023', 'invalid_delivery_status',
  'a delivery finishes as done or failed'
);

select throws_ok(
  $$select public.finish_github_delivery('d-1', 'done', null, null, null)$$,
  '23514', null,
  'a done delivery needs an outcome'
);

select is(
  public.finish_github_delivery('d-1', 'done', 'accepted',
    'b0000000-0000-0000-0000-000000000001', null),
  true,
  'a pending delivery finishes'
);

select ok(
  (select status = 'done' and outcome = 'accepted' and completed_at is not null
          and locked_until is null and last_error = 'GitHub answered 502'
   from public.github_deliveries where id = 'd-1'),
  'a finished delivery records its outcome and keeps the last error'
);

select is(
  public.finish_github_delivery('d-1', 'failed', null, null, 'late'),
  false,
  'a finished delivery cannot be finished again'
);

select is(
  (select count(*)::integer from public.claim_github_delivery('d-1', 300)),
  0,
  'a finished delivery cannot be claimed'
);

-- rerun_github_delivery -----------------------------------------------------------

select is(
  public.rerun_github_delivery(111, 5001),
  'd-1',
  'a re-run of a finished delivery''s check run reopens it'
);

select ok(
  (select status = 'pending' and outcome is null and attempts = 0
          and check_run_id is null and completed_at is null and publisher_user_id is null
          and sender_github_id = 1001
   from public.github_deliveries where id = 'd-1'),
  'a reopened delivery starts over, keeping the original sender'
);

select is(
  (select count(*)::integer from public.claim_github_delivery('d-1', 300)),
  1,
  'a reopened delivery can be claimed'
);

select is(
  public.rerun_github_delivery(111, 5001),
  null,
  'a delivery being processed is not reopened'
);

select public.set_github_delivery_check_run('d-1', 333);
select public.finish_github_delivery('d-1', 'failed', null, null, 'gave up');

select is(
  public.rerun_github_delivery(333, 5002),
  null,
  'a check run from another installation reopens nothing'
);

select public.record_github_installation_event(5001, 'deleted');

select is(
  public.rerun_github_delivery(333, 5001),
  null,
  'a re-run after the app was uninstalled reopens nothing'
);

select ok(
  has_function_privilege('service_role', 'public.rerun_github_delivery(bigint, bigint)', 'execute')
  and not has_function_privilege('authenticated', 'public.rerun_github_delivery(bigint, bigint)', 'execute'),
  'rerun_github_delivery is service_role only'
);

select is(
  (select command from cron.job where jobname = 'retry-github-deliveries'),
  'select private.call_job(''retry-github-deliveries'') where private.has_github_deliveries_due()',
  'pg_cron calls the retry job every minute, only when a delivery is due'
);

select * from finish();
rollback;
