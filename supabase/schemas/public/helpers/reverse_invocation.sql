-- supabase/schemas/helpers/reverse_invocation.sql
--
-- Undoes a settled invocation: refunds the consumer and claws back the
-- provider's earning, together or not at all.
--
-- This is the MANUAL path, for the ambiguous cases that route to a human. A
-- failure caught before settlement uses fail_invocation_credits instead, which
-- never creates an earning to claw back.
--
-- A partial reversal is the worst state this ledger can reach, which is why
-- both sides move in one function and one transaction.
create or replace function public.reverse_invocation (
  arg_invocation_id text,
  arg_reason text,
  arg_reversed_by text default 'system'
)
returns table (reversal_id text, reverses_transaction_id text)
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_row public.transactions;
  let_reversal_id text;
  let_any boolean := false;
begin
  -- Required, because the first reversal you make in month two is
  -- unexplainable by month three without it.
  if arg_reason is null or length(trim(arg_reason)) = 0 then
    raise exception 'reversal_reason_required' using errcode = '22023';
  end if;

  for let_row in
    select *
    from public.transactions
    where invocation_id = arg_invocation_id
      and transaction_type in ('invocation', 'earning')
      and status = 'settled'
    order by transaction_type
  loop
    -- Locks each affected owner, consumer and provider alike, so a refund
    -- cannot race a concurrent invocation on either side.
    perform 1 from public.owners where id = let_row.owner_id for update;

    let_reversal_id := private.insert_reversal(let_row.id, arg_reason, arg_reversed_by);
    let_any := true;

    reversal_id := let_reversal_id;
    reverses_transaction_id := let_row.id;
    return next;
  end loop;

  if not let_any then
    raise exception 'nothing_to_reverse'
      using errcode = 'P0002',
            detail = 'No settled transactions for this invocation.';
  end if;
end;
$$;

revoke all on function public.reverse_invocation (text, text, text) from public, anon, authenticated;
grant execute on function public.reverse_invocation (text, text, text) to service_role;

comment on function public.reverse_invocation is
  'Refunds a settled invocation and claws back the matching earning, together or not at all.';