-- Hand-written. Do not generate this with the declarative sync.
--
-- Phase 4 of the skills sprint: the email queue. pgmq.create is a function
-- call that makes the queue's tables, which the sync can't express.
--
-- To add it, AFTER the sync migration that creates the pgmq extension and the
-- public/helpers/email_queue.sql wrappers:
--   supabase migration new create_email_queue
-- paste this body into the generated file, and apply it with
--   supabase migration up --local
--
-- pgmq marks the queue's tables as part of the extension, so later syncs
-- leave them alone. If a sync ever proposes dropping pgmq.q_emails or
-- pgmq.a_emails, don't apply it.

select pgmq.create('emails');
