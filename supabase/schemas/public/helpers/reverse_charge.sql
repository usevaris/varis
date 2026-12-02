-- Reversing a charge by hand: refunding the buyer and clawing back the
-- seller's earning, together or not at all.
--
-- One layer each:
--   private.insert_reversal   writes one reversal row against one row
--                             (private/helpers/reverse_transaction.sql). The
--                             only place a reversal is written.
--   public.reverse_charge     decides which rows a refund reverses: the
--                             charge and the earning that references it.
--   public.reverse_invocation finds a call's charge, for callers that know
--                             the invocation, and hands it to reverse_charge.
--
-- This is the MANUAL path, for the ambiguous cases that route to a human. A
-- failure caught before settlement uses fail_invocation_credits instead, which
-- never creates an earning to claw back. A partial reversal is the worst state
-- this ledger can reach, which is why both sides move in one transaction.

-- Refunds one charge and claws back the earning it paid, together or not
-- at all (Q10). Takes the charge's ID, a skill's or a service call's alike.
-- Manual, for the cases that route to a person; nothing reverses a charge on
-- its own. Locks both owners, so a refund can't race a concurrent charge on
-- either side.
--
-- The earning is the one that references the charge: through
-- parent_transaction_id for a skill charge, through invocation_id for a
-- call until invocations move to the same link (todo in the plan).
create or replace function public.reverse_charge(
  arg_transaction_id text,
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
  let_charge public.transactions;
  let_row public.transactions;
begin
  if arg_reason is null or length(trim(arg_reason)) = 0 then
    raise exception 'reversal_reason_required' using errcode = '22023';
  end if;

  select * into let_charge from public.transactions as t where t.id = arg_transaction_id;
  if not found or let_charge.transaction_type not in ('skill_charge', 'invocation') then
    raise exception 'charge_not_found' using errcode = 'P0002';
  end if;

  -- The charge, then its earning.
  for let_row in
    select t.*
    from public.transactions as t
    where t.id = let_charge.id
       or (let_charge.transaction_type = 'skill_charge'
           and t.transaction_type = 'skill_earning'
           and t.parent_transaction_id = let_charge.id)
       or (let_charge.transaction_type = 'invocation'
           and t.transaction_type = 'earning'
           and t.invocation_id = let_charge.invocation_id)
    order by (t.id = let_charge.id) desc
  loop
    perform 1 from public.owners as o where o.id = let_row.owner_id for update;
    reversal_id := private.insert_reversal(let_row.id, arg_reason, arg_reversed_by);
    reverses_transaction_id := let_row.id;
    return next;
  end loop;
end;
$$;

-- Undoes a settled invocation, given the invocation rather than its charge.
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
  let_charge_id text;
begin
  select t.id into let_charge_id
  from public.transactions as t
  where t.invocation_id = arg_invocation_id
    and t.transaction_type = 'invocation'
    and t.status = 'settled';

  if let_charge_id is null then
    raise exception 'nothing_to_reverse'
      using errcode = 'P0002',
            detail = 'No settled transactions for this invocation.';
  end if;

  return query select * from public.reverse_charge(let_charge_id, arg_reason, arg_reversed_by);
end;
$$;

revoke all on function public.reverse_invocation (text, text, text) from public, anon, authenticated;
grant execute on function public.reverse_invocation (text, text, text) to service_role;

comment on function public.reverse_invocation is
  'Refunds a settled invocation and claws back the matching earning, together or not at all.';
