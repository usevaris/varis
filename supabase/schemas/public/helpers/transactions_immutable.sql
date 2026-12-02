
-- The rule that makes a mutable status column safe.
--
-- "A settled row is never edited" and "status moves forward" are in tension: a
-- hold becoming a settlement IS an edit. The tension resolves only if the
-- amounts underneath the status cannot move. Then an edit can change what a
-- row MEANS but never what it is WORTH, and the ledger still reconstructs.
--
-- Without this trigger that guarantee is a convention, and conventions lose to
-- one bad afternoon.
create or replace function private.transactions_guard_update ()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.id is distinct from old.id
    or new.owner_id is distinct from old.owner_id
    or new.transaction_type is distinct from old.transaction_type
    or new.credits is distinct from old.credits
    or new.gross_credits is distinct from old.gross_credits
    or new.fee_credits is distinct from old.fee_credits
    or new.invocation_id is distinct from old.invocation_id
    or new.acting_agent_id is distinct from old.acting_agent_id
    or new.parent_transaction_id is distinct from old.parent_transaction_id
    or new.payout_period is distinct from old.payout_period
    or new.idempotency_key is distinct from old.idempotency_key
    or new.grant_reason is distinct from old.grant_reason
    or new.created_at is distinct from old.created_at
  then
    raise exception 'transaction_amounts_are_immutable'
      using errcode = '23514',
            detail = 'Only status and its timestamps may change. Correct a transaction with a reversal row.';
  end if;

  -- Forward only. hold -> settled, hold -> failed. Nothing else, ever.
  -- A settled row does not become failed, and neither terminal state moves
  -- again: undoing a settlement is a reversal row, not an edit.
  if old.status <> new.status then
    if not (old.status = 'hold' and new.status in ('settled', 'failed')) then
      raise exception 'invalid_status_transition'
        using errcode = '23514',
              detail = format('%s -> %s is not allowed', old.status, new.status);
    end if;
  end if;

  -- The two outcome fields of a payout, written once as it leaves hold: the
  -- transfer as it settles, the reason as it fails. A payout is held before
  -- Stripe is called, so neither can exist on insert. Every other row, and
  -- every other moment, keeps both exactly as they were.
  if new.external_reference is distinct from old.external_reference
    and not (
      old.transaction_type = 'payout'
      and old.status = 'hold' and new.status = 'settled'
      and old.external_reference is null
    )
  then
    raise exception 'transaction_amounts_are_immutable'
      using errcode = '23514',
            detail = 'external_reference is set once, when a payout settles.';
  end if;

  if new.failure_reason is distinct from old.failure_reason
    and not (
      old.transaction_type = 'payout'
      and old.status = 'hold' and new.status = 'failed'
      and old.failure_reason is null
    )
  then
    raise exception 'transaction_amounts_are_immutable'
      using errcode = '23514',
            detail = 'failure_reason is set once, when a payout fails.';
  end if;

  -- Write-once timestamps. A second settle would otherwise silently move the
  -- clock and break any reconstruction of a past balance.
  if old.held_at is not null and new.held_at is distinct from old.held_at then
    raise exception 'held_at_is_write_once' using errcode = '23514';
  end if;

  if old.completed_at is not null and new.completed_at is distinct from old.completed_at then
    raise exception 'completed_at_is_write_once' using errcode = '23514';
  end if;

  return new;
end;
$$;

-- Deleting a money row is never correct. A mistake is corrected with a
-- reversal, which leaves both rows visible.
create or replace function private.transactions_guard_delete ()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'transactions_are_append_only'
    using errcode = '23514',
          detail = 'Reverse the transaction instead of deleting it.';
end;
$$;


create trigger transactions_guard_update_trigger
  before update on public.transactions
  for each row
  execute function private.transactions_guard_update();

create trigger transactions_guard_delete_trigger
  before delete on public.transactions
  for each row
  execute function private.transactions_guard_delete();