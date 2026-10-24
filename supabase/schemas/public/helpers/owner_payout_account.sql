-- The owner's Stripe connected account and its payouts status, for Connect
-- onboarding (M5). private.owner_configs is otherwise unreachable.
--
-- The two the dashboard calls take the acting user and check membership,
-- because service_role carries no session and the caller's word is not proof.
-- The third is for the Stripe webhook, which has no user: it is keyed by the
-- connected account, and only stores what Stripe reported.

-- The owner's connected account, or null, and its status, with what the
-- earnings panel shows beside them: what is transferable as of arg_cutoff
-- (the caller's hold period, from lib/payments/payout-rules.ts), and the
-- owner's most recent payout, as the amount transferred, fee taken. Always one row: an owner with no config row
-- reads as not_started, and one never paid has null last_payout_* columns.
create or replace function public.owner_payout_account (
  arg_owner_id text,
  arg_user_id uuid,
  arg_cutoff timestamptz
)
returns table (
  stripe_account_id text,
  payouts_status text,
  transferable_credits bigint,
  last_payout_credits bigint,
  last_payout_status text,
  last_payout_at timestamptz
)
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

  if arg_cutoff is null then
    raise exception 'payout_cutoff_required' using errcode = '22023';
  end if;

  return query
    select
      c.stripe_account_id,
      coalesce(c.payouts_status, 'not_started'),
      coalesce(
        (select tc.credits
          from private.transferable_credits(arg_cutoff, arg_owner_id) as tc),
        0
      )::bigint,
      (-p.credits - coalesce(p.fee_credits, 0))::bigint,
      p.status,
      coalesce(p.completed_at, p.created_at)
    from public.owners as o
    left join private.owner_configs as c on c.owner_id = o.id
    left join lateral (
      select t.credits, t.fee_credits, t.status, t.completed_at, t.created_at
      from public.transactions as t
      where t.owner_id = o.id
        and t.transaction_type = 'payout'
      order by t.payout_period desc, t.created_at desc
      limit 1
    ) as p on true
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

-- Stores what Stripe reports about a connected account, its status and its
-- country, and returns the owner it belongs to, or null for an account Varis
-- never recorded (another platform's test account, or one whose owner was
-- deleted).
--
-- not_started is not accepted: an account that exists has started.
--
-- The country is write-once. Null leaves it as it is, for a read where Stripe
-- reported none; the same country again changes nothing; a different one
-- raises, because Stripe accounts do not change country and a mismatch means
-- the caller read the wrong account.
create or replace function public.set_payouts_status (
  arg_stripe_account_id text,
  arg_payouts_status text,
  arg_payout_country text
)
returns text
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_owner_id text;
  let_country text;
begin
  if arg_payouts_status not in ('pending', 'verified', 'restricted') then
    raise exception 'invalid payouts status %', arg_payouts_status
      using errcode = '22023';
  end if;

  if arg_payout_country is not null and arg_payout_country !~ '^[A-Z]{2}$' then
    raise exception 'invalid payout country %', arg_payout_country
      using errcode = '22023';
  end if;

  select c.owner_id, c.payout_country into let_owner_id, let_country
  from private.owner_configs as c
  where c.stripe_account_id = arg_stripe_account_id
  for update;

  if let_owner_id is null then
    return null;
  end if;

  if let_country is not null and arg_payout_country is not null
    and let_country <> arg_payout_country then
    raise exception 'payout_country_conflict'
      using errcode = '23505',
            detail = format('%s is recorded in %s, not %s.',
              arg_stripe_account_id, let_country, arg_payout_country);
  end if;

  update private.owner_configs as c
  set payouts_status = arg_payouts_status,
      payout_country = coalesce(c.payout_country, arg_payout_country)
  where c.owner_id = let_owner_id;

  return let_owner_id;
end;
$$;

revoke all on function public.owner_payout_account (text, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.set_owner_stripe_account_id (text, uuid, text) from public, anon, authenticated;
revoke all on function public.set_payouts_status (text, text, text) from public, anon, authenticated;

grant execute on function public.owner_payout_account (text, uuid, timestamptz) to service_role;
grant execute on function public.set_owner_stripe_account_id (text, uuid, text) to service_role;
grant execute on function public.set_payouts_status (text, text, text) to service_role;
