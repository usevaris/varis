-- The owner's Stripe connected account and its payouts status, for Connect
-- onboarding (M5). private.owner_configs is otherwise unreachable.
--
-- The two the dashboard calls take the acting user and check membership,
-- because service_role carries no session and the caller's word is not proof.
-- The third is for the Stripe webhook, which has no user: it is keyed by the
-- connected account, and only moves a status Stripe reported.

-- The owner's connected account, or null, and its status. Always one row:
-- an owner with no config row reads as not_started.
create or replace function public.owner_payout_account (
  arg_owner_id text,
  arg_user_id uuid
)
returns table (stripe_account_id text, payouts_status text)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'user % is not a member of owner %', arg_user_id, arg_owner_id
      using errcode = '42501';
  end if;

  return query
    select
      c.stripe_account_id,
      coalesce(c.payouts_status, 'not_started')
    from public.owners as o
    left join private.owner_configs as c on c.owner_id = o.id
    where o.id = arg_owner_id;
end;
$$;

-- Records the owner's connected account, moving the owner to pending, and
-- returns the account on record.
--
-- Write-once. If the owner already has an account, it is returned unchanged,
-- its status untouched, and arg_stripe_account_id is ignored. Two first
-- onboardings racing each create an account in Stripe; one wins here, and
-- both callers carry on with the winner.
create or replace function public.set_owner_stripe_account_id (
  arg_owner_id text,
  arg_user_id uuid,
  arg_stripe_account_id text
)
returns text
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_stripe_account_id text;
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'user % is not a member of owner %', arg_user_id, arg_owner_id
      using errcode = '42501';
  end if;

  insert into private.owner_configs as c (owner_id, stripe_account_id, payouts_status)
  values (arg_owner_id, arg_stripe_account_id, 'pending')
  on conflict (owner_id) do update
    set
      stripe_account_id = coalesce(c.stripe_account_id, excluded.stripe_account_id),
      payouts_status = case
        when c.stripe_account_id is null then 'pending'
        else c.payouts_status
      end
  returning c.stripe_account_id into let_stripe_account_id;

  return let_stripe_account_id;
end;
$$;

-- Moves a connected account to the status Stripe reports, and returns the
-- owner it belongs to, or null for an account Varis never recorded (another
-- platform's test account, or one whose owner was deleted).
--
-- not_started is not accepted: an account that exists has started.
create or replace function public.set_payouts_status (
  arg_stripe_account_id text,
  arg_payouts_status text
)
returns text
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_owner_id text;
begin
  if arg_payouts_status not in ('pending', 'verified', 'restricted') then
    raise exception 'invalid payouts status %', arg_payouts_status
      using errcode = '22023';
  end if;

  update private.owner_configs as c
  set payouts_status = arg_payouts_status
  where c.stripe_account_id = arg_stripe_account_id
  returning c.owner_id into let_owner_id;

  return let_owner_id;
end;
$$;

revoke all on function public.owner_payout_account (text, uuid) from public, anon, authenticated;
revoke all on function public.set_owner_stripe_account_id (text, uuid, text) from public, anon, authenticated;
revoke all on function public.set_payouts_status (text, text) from public, anon, authenticated;

grant execute on function public.owner_payout_account (text, uuid) to service_role;
grant execute on function public.set_owner_stripe_account_id (text, uuid, text) to service_role;
grant execute on function public.set_payouts_status (text, text) to service_role;
