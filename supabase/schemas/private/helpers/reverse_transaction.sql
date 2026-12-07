-- Writes one reversal row against one settled row: in full, or, with
-- arg_credits, for part of it. Partial reversals are for payouts, where a
-- transfer can be pulled back in part. A partial reversal carries no fees, so
-- a fee is returned whole or not at all: a partially reversed payout keeps
-- its fee. Any other row with fees always reverses in full.
--
-- PRIVATE on purpose. A reversal is almost never correct on its own: reversing
-- a consumer's charge without reversing the provider's earning leaves the
-- platform funding the refund out of its own pocket. public.reverse_invocation
-- is the supported entry point, and it does both.
create or replace function private.insert_reversal (
  arg_transaction_id text,
  arg_reason text,
  arg_reversed_by text,
  arg_credits integer default null
)
returns text
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  let_parent public.transactions;
  let_reversal_id text;
begin
  select * into let_parent
  from public.transactions
  where id = arg_transaction_id;

  if let_parent.id is null then
    raise exception 'transaction_not_found' using errcode = 'P0002';
  end if;

  if let_parent.status <> 'settled' then
    raise exception 'only_settled_transactions_reverse'
      using errcode = '23514',
            detail = format('This transaction is %s.', let_parent.status);
  end if;

  if let_parent.transaction_type = 'reversal' then
    raise exception 'cannot_reverse_a_reversal' using errcode = '23514';
  end if;

  -- A partial amount is signed like the reversal it makes, and no larger
  -- than the row it reverses.
  if arg_credits is not null and (
    (let_parent.gross_credits is not null and let_parent.transaction_type <> 'payout')
    or sign(arg_credits) <> -sign(let_parent.credits)
    or abs(arg_credits) > abs(let_parent.credits)
  ) then
    raise exception 'invalid_partial_reversal'
      using errcode = '22023',
            detail = format('%s credits against %s on %s.',
              arg_credits, let_parent.credits, let_parent.id);
  end if;

  -- Opposite sign, same magnitude, same owner, same pool. The pair nets to
  -- zero by plain addition, which is why public.balances needs no reversal
  -- logic of its own.
  --
  -- Fees mirror too, so a reversed call returns the buyer's fee with the
  -- charge, and a reversed payout returns its fee with the earnings. Keeping
  -- the fee on a refund would charge someone for revenue Varis did not earn.
  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, invocation_id, parent_transaction_id,
    reversal_reason, reversed_by, completed_at
  )
  values (
    let_parent.owner_id, 'reversal', coalesce(arg_credits, -let_parent.credits),
    case when arg_credits is null then -let_parent.gross_credits end,
    case when arg_credits is null then -let_parent.fee_credits end,
    'settled', let_parent.invocation_id, let_parent.id,
    arg_reason, arg_reversed_by, now()
  )
  returning id into let_reversal_id;

  return let_reversal_id;
end;
$$;

comment on function private.insert_reversal is
  'One reversal row against one settled row. Private: use public.reverse_charge, which reverses a charge and its earning together.';