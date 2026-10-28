-- The first-action grant: $2 of credit, once per owner, for the first key
-- action the owner takes. Publishing a service, topping up, or a first paid
-- call that the balance can't cover each earn it, whichever comes first.
--
-- ONCE PER OWNER, however many members it has. The unique index
-- transactions_one_grant_per_owner_idx makes that a storage guarantee, so it
-- holds when owners gain several members through public.members, and when a
-- user belongs to several owners: each owner earns its own grant by its own
-- action.
--
-- ANY GRANT COUNTS, coupons included. An owner that redeemed a grant coupon
-- before its first key action has had its free credit, and earns no $2 on
-- top. A coupon redeemed after the $2 grant still pays: coupons have no such
-- limit.
--
-- Every granted credit spent on a paid service becomes a real provider
-- payout, so this amount is a liability per owner, not just a promotion.

-- The grant, in credits. The one place the amount lives.
create or replace function private.first_action_grant_credits ()
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
  select 20000;
$$;

-- Grants the owner its first-action credits, for arg_reason, unless it has
-- had a grant of any kind already. Returns the grant's transaction id, or null when the
-- owner already had one: a normal outcome, not an error.
--
-- Locks the owner, so two first actions racing grant once. Callers run it
-- inside their own transaction, so the grant lands with the action or not at
-- all.
create or replace function private.grant_first_action_credits (
  arg_owner_id text,
  arg_reason text
)
returns text
language plpgsql
volatile
set search_path = public, private, pg_temp
as $$
declare
  let_transaction_id text;
begin
  if arg_reason is null
    or arg_reason not in ('first_publish', 'first_top_up', 'first_invocation') then
    raise exception 'invalid_grant_reason' using errcode = '22023';
  end if;

  perform 1 from public.owners where id = arg_owner_id for update;
  if not found then
    raise exception 'owner_not_found' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.transactions
    where owner_id = arg_owner_id and transaction_type = 'grant'
  ) then
    return null;
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, status, completed_at, grant_reason
  )
  values (
    arg_owner_id, 'grant', private.first_action_grant_credits(), 'settled',
    now(), arg_reason
  )
  returning id into let_transaction_id;

  return let_transaction_id;
end;
$$;

comment on function private.grant_first_action_credits is
  'The $2 first-action grant, once per owner. Returns null when the owner already had a grant.';
