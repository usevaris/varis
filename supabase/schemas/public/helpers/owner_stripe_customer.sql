-- The owner's Stripe customer, read and set by the dashboard's top-up server
-- actions on service_role. private.owner_configs is otherwise unreachable.
--
-- Both take the acting user and check membership, because service_role
-- carries no session and the caller's word is not proof.

-- Null when the owner has never topped up from the dashboard.
create or replace function public.owner_stripe_customer_id (
  arg_owner_id text,
  arg_user_id uuid
)
returns text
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

  return (
    select stripe_customer_id
    from private.owner_configs
    where owner_id = arg_owner_id
  );
end;
$$;

-- Records the owner's Stripe customer and returns the one on record.
--
-- Write-once. If the owner already has a customer, it is returned unchanged
-- and arg_stripe_customer_id is ignored. Two first top-ups racing each create
-- a customer in Stripe; one wins here, and both callers carry on with the
-- winner.
create or replace function public.set_owner_stripe_customer_id (
  arg_owner_id text,
  arg_user_id uuid,
  arg_stripe_customer_id text
)
returns text
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_stripe_customer_id text;
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'user % is not a member of owner %', arg_user_id, arg_owner_id
      using errcode = '42501';
  end if;

  insert into private.owner_configs (owner_id, stripe_customer_id)
  values (arg_owner_id, arg_stripe_customer_id)
  on conflict (owner_id) do update
    set stripe_customer_id = coalesce(
      private.owner_configs.stripe_customer_id,
      excluded.stripe_customer_id
    )
  returning stripe_customer_id into let_stripe_customer_id;

  return let_stripe_customer_id;
end;
$$;

revoke all on function public.owner_stripe_customer_id (text, uuid) from public, anon, authenticated;
revoke all on function public.set_owner_stripe_customer_id (text, uuid, text) from public, anon, authenticated;

grant execute on function public.owner_stripe_customer_id (text, uuid) to service_role;
grant execute on function public.set_owner_stripe_customer_id (text, uuid, text) to service_role;
