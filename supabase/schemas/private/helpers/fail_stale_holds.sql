-- Releases invocation holds the gateway abandoned.
--
-- The gateway settles or fails every hold it places, within the provider's
-- 30-second timeout. A hold still open after five minutes means the process
-- died between hold_invocation_credits and the settlement, and nothing else
-- will ever close it. Until something does, those credits count against the
-- owner's available balance.
--
-- Failing a hold is the release: public.balances stops counting it. No
-- earning is written, because only settlement pays the provider.
--
-- Invocation holds only. A payout is also held until its transfer confirms,
-- and that can take days.
--
-- Scheduled from pg_cron every five minutes by the migration that creates
-- the job 'fail-stale-holds'. Not exposed through PostgREST: private schema,
-- no grants.
create or replace function private.fail_stale_holds (
  arg_older_than interval default '00:05:00'
)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  let_count integer;
begin
  with let_failed as (
    update public.transactions
    set status = 'failed',
        completed_at = now()
    where status = 'hold'
      and transaction_type = 'invocation'
      and held_at < now() - arg_older_than
    returning id
  )
  select count(*) into let_count from let_failed;

  return let_count;
end;
$$;

revoke all on function private.fail_stale_holds (interval) from public, anon, authenticated, service_role;
