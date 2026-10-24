-- Credits money that arrived through the payment processor.
--
-- Called by the Stripe webhook when a PaymentIntent succeeds, and by the
-- reconciliation job for any payment the webhook missed. Both may see the
-- same payment more than once, so this is idempotent on the processor's
-- reference: the first call inserts one settled topup row, every later call
-- inserts nothing and reports the row already there.
--
-- A repeat with a different owner or amount is not a repeat. It means the
-- caller read the payment wrongly, so it raises rather than hide the
-- disagreement.
--
-- Money is integers: credits, never dollars. The caller has already checked
-- the credits against the amount the processor actually received.
--
-- A top-up is a key action, so an owner's first one also earns the
-- first-action grant, as its own grant row, unless the owner already had one.
-- It lands only with a new top-up row, never on a repeat.
create or replace function public.credit_topup (
  arg_owner_id text,
  arg_credits integer,
  arg_external_reference text
)
returns table (transaction_id text, credited boolean)
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_transaction_id text;
  let_existing public.transactions;
begin
  if arg_credits is null or arg_credits <= 0 then
    raise exception 'topup_must_be_positive' using errcode = '22023';
  end if;

  if arg_external_reference is null or trim(arg_external_reference) = '' then
    raise exception 'topup_reference_required' using errcode = '22023';
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, status, completed_at, external_reference
  )
  values (
    arg_owner_id, 'topup', arg_credits, 'settled', now(), arg_external_reference
  )
  on conflict (external_reference) where external_reference is not null
    do nothing
  returning id into let_transaction_id;

  if let_transaction_id is not null then
    perform private.grant_first_action_credits(arg_owner_id, 'first_top_up');
    return query select let_transaction_id, true;
    return;
  end if;

  select * into let_existing
  from public.transactions
  where external_reference = arg_external_reference;

  if let_existing.owner_id is distinct from arg_owner_id
    or let_existing.credits is distinct from arg_credits
    or let_existing.transaction_type is distinct from 'topup' then
    raise exception 'topup_reference_conflict'
      using errcode = '23505',
            detail = format(
              '%s is already recorded as %s for %s credits on %s',
              arg_external_reference, let_existing.transaction_type,
              let_existing.credits, let_existing.owner_id
            );
  end if;

  return query select let_existing.id, false;
end;
$$;

revoke all on function public.credit_topup (text, integer, text) from public, anon, authenticated;
grant execute on function public.credit_topup (text, integer, text) to service_role;

comment on function public.credit_topup is
  'Credits a processor payment once, keyed by its reference. Returns the topup row and whether this call created it.';
