-- The buyer side of the first-action grant, for the gateway.
--
-- Called when an owner's paid call fails the pre-check for insufficient
-- funds. An owner that has never had a grant has never published or topped
-- up, so its balance is empty and its first paid call always lands here.
--
-- Grants only when the grant would cover the call: the charge, fee included,
-- against the available balance plus the grant. A call the grant can't cover
-- earns nothing, and the owner is asked to top up; the first top-up earns the
-- grant instead.
--
-- Returns the credits granted, or 0. The caller derives the owner from the
-- agent's credential and passes the charge check_invocation_allowed quoted.
create or replace function public.grant_first_invocation_credits (
  arg_owner_id text,
  arg_charge_credits integer
)
returns integer
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_available bigint;
begin
  if arg_charge_credits is null or arg_charge_credits <= 0 then
    raise exception 'charge_must_be_positive' using errcode = '22023';
  end if;

  -- The same lock grant_first_action_credits takes, held for the balance read
  -- too, so a concurrent call can't change what the grant has to cover.
  perform 1 from public.owners where id = arg_owner_id for update;
  if not found then
    raise exception 'owner_not_found' using errcode = 'P0002';
  end if;

  select b.available_credits into let_available
  from public.balances as b
  where b.owner_id = arg_owner_id;

  if coalesce(let_available, 0) + private.first_action_grant_credits()
    < arg_charge_credits then
    return 0;
  end if;

  if private.grant_first_action_credits(arg_owner_id, 'first_invocation') is null then
    return 0;
  end if;

  return private.first_action_grant_credits();
end;
$$;

revoke all on function public.grant_first_invocation_credits (text, integer) from public, anon, authenticated;
grant execute on function public.grant_first_invocation_credits (text, integer) to service_role;

comment on function public.grant_first_invocation_credits is
  'Grants the first-action credits on a first paid call the balance cannot cover, when the grant covers it. Returns the credits granted, or 0.';
