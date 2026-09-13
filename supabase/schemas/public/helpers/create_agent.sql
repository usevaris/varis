-- create_agent: one form, three tables, one transaction.
--
-- The dashboard creates an agent and mints its first credential together. Two
-- separate steps would leave people holding agents with no credential, which
-- looks broken and has no obvious repair.
--
-- Returns the plaintext secret. This is the only time it exists anywhere. The
-- caller shows it once and never again.
--
-- Lives in public rather than private because PostgREST only exposes public,
-- and this is called by RPC. Access is controlled by grants instead: execute is
-- revoked from anon and authenticated, and granted to service_role only. See
-- schemas/public/grants/01_function_grants.sql.
--
-- That means a route handler using the secret key calls this, and the browser
-- cannot. The route handler is where the membership check happens, because this
-- function runs with elevated rights and will not check for you.

create function public.create_agent(
  arg_owner_id text,
  arg_name text,
  arg_created_by_user_id uuid,
  arg_daily_credit_limit integer default null,
  arg_per_call_credit_limit integer default null,
  arg_category_slugs text[] default null
)
returns table (
  agent_id text,
  credential_id text,
  secret text,
  display_prefix text
)
language plpgsql
volatile
security definer
set search_path = public, private
as $$
declare
  let_agent_id text;
  let_credential_id text;
  let_secret text;
  let_display_prefix text;
  let_scope text;
  let_name text;
begin
  -- Elevated rights, so authorization happens here rather than in the caller.
  if not public.is_member(arg_owner_id, arg_created_by_user_id) then
    raise exception 'user % is not a member of owner %',
      arg_created_by_user_id, arg_owner_id
      using errcode = '42501';
  end if;

  let_name := trim(arg_name);
  if let_name = '' then
    raise exception 'agent name cannot be empty' using errcode = '22023';
  end if;

  -- A null or empty category list means unrestricted. An explicit list
  -- restricts, and the scope column is what makes an empty agent_categories
  -- table unambiguous later.
  if arg_category_slugs is null or cardinality(arg_category_slugs) = 0 then
    let_scope := 'all';
  else
    let_scope := 'listed';
  end if;

  insert into public.agents (
    owner_id, name, created_by_user_id,
    daily_credit_limit, per_call_credit_limit, category_scope
  )
  values (
    arg_owner_id, let_name, arg_created_by_user_id,
    arg_daily_credit_limit, arg_per_call_credit_limit, let_scope
  )
  returning id into let_agent_id;

  if let_scope = 'listed' then
    insert into public.agent_categories (agent_id, category_slug)
    select let_agent_id, unnest(arg_category_slugs)
    on conflict do nothing;
  end if;

  let_secret := private.generate_secret('ak');
  let_display_prefix := substr(let_secret, 1, 13);

  insert into public.agent_credentials (
    agent_id, credential_type, secret_hash, display_prefix
  )
  values (
    let_agent_id, 'key', private.hash_secret(let_secret), let_display_prefix
  )
  returning id into let_credential_id;

  return query select
    let_agent_id,
    let_credential_id,
    let_secret,
    let_display_prefix;
end;
$$;

comment on function public.create_agent is
  'Creates an agent, its category scope, and its first key in one transaction. Returns the secret once.';