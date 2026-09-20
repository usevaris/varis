-- Releases a hold for an invocation that failed.
--
-- The row stays, marked failed. The consumer watched their available balance
-- dip while the call was in flight, and the ledger has to explain that.
--
-- No earning row is written: nothing was delivered.
--
-- Idempotent on an already-failed row, because the gateway can retry this path
-- after a dropped connection.
create or replace function public.fail_invocation_credits (
  arg_invocation_id text
)
returns text
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_hold public.transactions;
begin
  select * into let_hold
  from public.transactions
  where invocation_id = arg_invocation_id
    and transaction_type = 'invocation';

  -- Free invocation, or one that never reached the ledger.
  if let_hold.id is null then
    return null;
  end if;

  if let_hold.status = 'failed' then
    return let_hold.id;
  end if;

  if let_hold.status <> 'hold' then
    raise exception 'invocation_already_settled'
      using errcode = '23514',
            detail = 'Use reverse_invocation to undo a settled charge.';
  end if;

  update public.transactions
  set status = 'failed', completed_at = now()
  where id = let_hold.id;

  return let_hold.id;
end;
$$;

revoke all on function public.fail_invocation_credits (text) from public, anon, authenticated;
grant execute on function public.fail_invocation_credits (text) to service_role;

comment on function public.fail_invocation_credits is
  'Releases a hold for a failed invocation. The row stays, marked failed. No earning is written.';