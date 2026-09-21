-- supabase/schemas/helpers/grant_signup_credits.sql
--
-- Signup credits, once per HUMAN rather than once per owner. Creating a second
-- organisation is not a second grant.
--
-- Returns null when the user has already had one. That is a normal outcome,
-- not an error: a retried signup should not fail, it should just not
-- double-grant.
create or replace function public.grant_signup_credits (
  arg_owner_id text,
  arg_user_id uuid,
  arg_credits integer
)
returns text
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_transaction_id text;
begin
  if arg_credits <= 0 then
    raise exception 'grant_must_be_positive' using errcode = '22023';
  end if;

  perform 1 from public.owners where id = arg_owner_id for update;

  -- Already granted on this owner.
  if exists (
    select 1 from public.transactions
    where owner_id = arg_owner_id and transaction_type = 'grant'
  ) then
    return null;
  end if;

  -- Already granted on another of this user's owners. Checking every owner
  -- they belong to is what makes the limit hold however many they accumulate.
  --
  -- CONFIRM the members table and its columns before applying. If membership
  -- is modelled differently, this is the query to fix.
  if exists (
    select 1
    from public.transactions as t
    join public.members as m on m.owner_id = t.owner_id
    where m.user_id = arg_user_id
      and t.transaction_type = 'grant'
  ) then
    return null;
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, status, completed_at
  )
  values (arg_owner_id, 'grant', arg_credits, 'settled', now())
  returning id into let_transaction_id;

  return let_transaction_id;
end;
$$;

revoke all on function public.grant_signup_credits (text, uuid, integer) from public, anon, authenticated;
grant execute on function public.grant_signup_credits (text, uuid, integer) to service_role;

comment on function public.grant_signup_credits is
  'Signup credits, once per human across every owner they belong to. Returns null when already granted.';