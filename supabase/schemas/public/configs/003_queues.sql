-- Message queues. pgmq stores each queue as its own tables (pgmq.q_<name>
-- for messages, pgmq.a_<name> for the archive), and the pg-delta engine
-- manages queues like cron jobs: declared here as the pgmq.create call that
-- makes them, captured from pgmq's catalog, and replayed through pgmq's own
-- API. It never diffs the queue tables themselves, so messages survive every
-- sync. A queue that exists in the database but is missing here reads as
-- "drop it", and the sync refuses to plan.

-- Every email Varis sends. See public/helpers/email_queue.sql for the
-- wrappers and lib/email/queue.ts for the sender.
select pgmq.create('emails');
