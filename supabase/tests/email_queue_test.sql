-- supabase/tests/email_queue_test.sql
--
-- The email queue wrappers over pgmq, private.call_job, and the schedules
-- that drive the HTTP jobs. The sender's retry policy is tested in
-- lib/email/queue.test.ts.

begin;

-- Recount when you add or remove a test:
--   grep -cE '^select (has_|is\(|isnt\(|ok\(|throws_ok\(|lives_ok\()' email_queue_test.sql
select plan(20);

-- Structure -----------------------------------------------------------------

select has_function('public', 'enqueue_email', array['jsonb'], 'enqueue_email exists');
select has_function('private', 'call_job', array['text'], 'call_job exists');

select ok(
  exists (select 1 from pgmq.list_queues() where queue_name = 'emails'),
  'the emails queue exists');

-- Enqueue -------------------------------------------------------------------

create temporary table t_email on commit drop as
select '{"from":"Varis alerts <alerts@m.usevaris.com>","to":"a@example.test","subject":"Hi","html":"<p>Hi</p>","text":"Hi"}'::jsonb as message;

-- Start from an empty queue, whatever this database holds. Rolled back.
delete from pgmq.q_emails;

select is(private.has_emails_to_send(), false,
  'an empty queue gives the cron nothing to call the route for');

create temporary table t_sent on commit drop as
select public.enqueue_email((select message from t_email)) as msg_id;

select is(private.has_emails_to_send(), true,
  'a queued email makes the cron call the route');

select ok((select msg_id from t_sent) > 0, 'a complete email is queued and gets a message ID');

select throws_ok(
  $test$ select public.enqueue_email('{"from":"x","to":"a@example.test","subject":"Hi","html":"<p>Hi</p>"}') $test$,
  '22023'::text, 'invalid_email'::text,
  'an email without a text part is refused');

select throws_ok(
  $test$ select public.enqueue_email('"just a string"') $test$,
  '22023'::text, 'invalid_email'::text,
  'a message that is not an object is refused');

-- Read, hide, retry -----------------------------------------------------------

create temporary table t_read on commit drop as
select * from public.read_queued_emails(300, 10);

select is(
  (select row(read_ct, message ->> 'subject')::text from t_read
   where msg_id = (select msg_id from t_sent)),
  row(1, 'Hi')::text,
  'a read returns the email, on its first attempt');

select is(
  (select count(*)::int from public.read_queued_emails(300, 10)
   where msg_id = (select msg_id from t_sent)),
  0,
  'a read email stays hidden from the next read');

select is(private.has_emails_to_send(), false,
  'an email hidden mid-retry does not wake the route until its next try is due');

-- Make it visible again, as if its visibility window had passed.
select pgmq.set_vt('emails', (select msg_id from t_sent), 0);

select is(
  (select read_ct from public.read_queued_emails(300, 10)
   where msg_id = (select msg_id from t_sent)),
  2,
  'once its window passes, it reappears and the attempt count rises');

select throws_ok(
  $test$ select * from public.read_queued_emails(300, 101) $test$,
  '22023'::text, 'invalid_queue_read'::text,
  'a read of more than 100 is refused');

-- Delete and archive ------------------------------------------------------------

select is(public.delete_queued_email((select msg_id from t_sent)), true,
  'a sent email is deleted');

select is(public.delete_queued_email((select msg_id from t_sent)), false,
  'deleting it again finds nothing');

create temporary table t_dead on commit drop as
select public.enqueue_email((select message from t_email)) as msg_id;

select is(public.archive_queued_email((select msg_id from t_dead)), true,
  'an email out of tries is archived');

select is(
  (select count(*)::int from pgmq.a_emails where msg_id = (select msg_id from t_dead)),
  1,
  'and waits in the archive for a human');

-- call_job ------------------------------------------------------------------------

-- Whatever this database holds, the test sees no secrets. Rolled back.
delete from vault.secrets where name in ('jobs_base_url', 'cron_secret');

select is(private.call_job('send-emails'), null,
  'without the Vault secrets, call_job does nothing');

select throws_ok(
  $test$ select private.call_job('../admin') $test$,
  '22023'::text, 'invalid_job_name'::text,
  'a job name that could leave the jobs path is refused');

-- Privileges and schedules ---------------------------------------------------------

select ok(
  not has_function_privilege('authenticated', 'public.enqueue_email(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.enqueue_email(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.read_queued_emails(integer, integer)', 'execute')
  and has_function_privilege('service_role', 'public.enqueue_email(jsonb)', 'execute')
  and (select array_agg(jobname order by jobname) from cron.job
       where command like '%private.call_job(%')
      = array['provider-transfers', 'prune-skill-uploads', 'reconcile-topups', 'retry-github-deliveries', 'send-emails']
  and (select command from cron.job where jobname = 'send-emails')
      like '%where private.has_emails_to_send()%',
  'only service_role reaches the queue; pg_cron calls the HTTP jobs, send-emails only when ready');

select * from finish();
rollback;
