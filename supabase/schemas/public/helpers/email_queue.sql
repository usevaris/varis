-- The email queue: every email Varis sends goes through here.
--
-- A pgmq queue named 'emails', declared in public/configs/003_queues.sql. Think of it as a tray of
-- letters: enqueue_email drops one in; read_queued_emails takes some out and
-- hides them for a while; once a letter is sent, delete_queued_email throws it
-- away. If sending fails, or the sender crashes, the hidden letter reappears
-- when its time is up and is tried again, with read_ct counting the tries.
-- After too many, archive_queued_email moves it to pgmq's archive table, the
-- dead-letter pile, where it stays for a human to look at.
--
-- Each message is a whole email, rendered when it was queued: from, to,
-- subject, html, and text, plus an optional replyTo and idempotencyKey. The
-- sender (lib/email/queue.ts) only sends what it reads. The retry policy, how
-- long a letter hides and how many tries it gets, lives there too.
--
-- These wrappers exist so nothing outside the database touches pgmq itself:
-- the pgmq_public API stays off, and service_role has no rights on the pgmq
-- schema. Security definer, service_role only.

create or replace function public.enqueue_email(arg_message jsonb)
returns bigint
language plpgsql
volatile
security definer
set search_path = public, pgmq, pg_temp
as $$
begin
  -- The fields every send needs. Anything else the sender passes through.
  if arg_message is null
    or jsonb_typeof(arg_message) <> 'object'
    or coalesce(arg_message ->> 'from', '') = ''
    or coalesce(arg_message ->> 'to', '') = ''
    or coalesce(arg_message ->> 'subject', '') = ''
    or coalesce(arg_message ->> 'html', '') = ''
    or coalesce(arg_message ->> 'text', '') = ''
  then
    raise exception 'invalid_email'
      using errcode = '22023',
            detail = 'An email needs from, to, subject, html, and text.';
  end if;

  return (select pgmq.send('emails', arg_message));
end;
$$;

comment on function public.enqueue_email(jsonb) is
  'Queues one rendered email (from, to, subject, html, text). Returns its message ID.';

-- Takes up to arg_limit emails and hides them for arg_visibility_seconds, so
-- no other sender takes them meanwhile. A sender that doesn't delete or
-- archive one in that time lets it reappear for another try.
create or replace function public.read_queued_emails(
  arg_visibility_seconds integer,
  arg_limit integer
)
returns table (msg_id bigint, read_ct integer, message jsonb)
language plpgsql
volatile
security definer
set search_path = public, pgmq, pg_temp
as $$
begin
  if arg_visibility_seconds is null or arg_visibility_seconds < 1
    or arg_limit is null or arg_limit not between 1 and 100
  then
    raise exception 'invalid_queue_read' using errcode = '22023';
  end if;

  return query
  select r.msg_id, r.read_ct, r.message
  from pgmq.read('emails', arg_visibility_seconds, arg_limit) as r;
end;
$$;

comment on function public.read_queued_emails(integer, integer) is
  'Takes up to arg_limit queued emails, hidden from other readers for arg_visibility_seconds.';

-- Removes a sent email. True when it was still there.
create or replace function public.delete_queued_email(arg_msg_id bigint)
returns boolean
language sql
volatile
security definer
set search_path = public, pgmq, pg_temp
as $$
  select pgmq.delete('emails', arg_msg_id);
$$;

comment on function public.delete_queued_email(bigint) is
  'Removes a sent email from the queue.';

-- Moves an email that ran out of tries to the archive. True when it was
-- still in the queue.
create or replace function public.archive_queued_email(arg_msg_id bigint)
returns boolean
language sql
volatile
security definer
set search_path = public, pgmq, pg_temp
as $$
  select pgmq.archive('emails', arg_msg_id);
$$;

comment on function public.archive_queued_email(bigint) is
  'Moves an email that ran out of tries to the archive, for a human to look at.';

-- has_emails_to_send: whether a send-emails run would find anything.
--
-- The send-emails schedule runs every minute, but most minutes the queue is
-- empty: queueEmail sends each email straight after the request that queued
-- it, so the cron is only the retry. Calling the route anyway would wake a
-- Vercel function 1,440 times a day to read an empty queue. The schedule asks
-- this first, inside the database, and calls the route only when it's true.
--
-- "Ready" means visible: vt, the time a read email stays hidden until, has
-- passed. An email mid-retry is hidden, so it doesn't trigger a call until
-- its next try is due. Compared with clock_timestamp(), as pgmq.read does,
-- not now(), which stays fixed at the start of a transaction.
--
-- plpgsql rather than sql, so the body isn't checked when the function is
-- created: pgmq.q_emails exists only once 003_queues.sql creates the queue,
-- which may load after this file. Security definer, owned by postgres, for pg_cron alone.
create or replace function private.has_emails_to_send()
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pgmq, pg_temp
as $$
begin
  return exists (select 1 from pgmq.q_emails where vt <= clock_timestamp());
end;
$$;

comment on function private.has_emails_to_send() is
  'True when the email queue holds an email ready to send, so the send-emails cron calls the route only then.';

revoke all on function private.has_emails_to_send() from public;
