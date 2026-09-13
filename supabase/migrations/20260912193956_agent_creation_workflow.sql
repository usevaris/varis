SET local check_function_bodies = off;

DROP FUNCTION "public"."create_agent"(text, text, uuid, integer, integer, text[]);

CREATE OR REPLACE FUNCTION public.create_agent (
  arg_owner_id              text,
  arg_name                  text,
  arg_created_by_user_id    uuid,
  arg_daily_credit_limit    integer DEFAULT NULL::integer,
  arg_per_call_credit_limit integer DEFAULT NULL::integer,
  arg_category_slugs        text[]  DEFAULT NULL::text[]
)
  RETURNS TABLE (
    agent_id       text,
    credential_id  text,
    secret         text,
    display_prefix text
  )
  LANGUAGE plpgsql
  SET search_path TO 'public', 'private'
  AS $function$
declare
  let_agent_id text;
  let_credential_id text;
  let_secret text;
  let_display_prefix text;
  let_scope text;
  let_name text;
begin
  -- Elevated rights, so authorization happens here rather than in the caller.
  if not public.is_member(arg_owner_id) then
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
$function$;

CREATE OR REPLACE FUNCTION public.is_member (
  arg_owner_id text,
  arg_user_id  uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  select exists (
    select 1
    from public.members m
    where m.owner_id = arg_owner_id
      and m.user_id = arg_user_id
  );
$function$;

COMMENT ON FUNCTION "public"."create_agent"(text, text, uuid, integer, integer, text[]) IS 'Creates an agent, its category scope, and its first key in one transaction. Returns the secret once.';

COMMENT ON FUNCTION "public"."is_member"(text, uuid) IS 'Does the calling user belong to this owner? Called by service_role.';

REVOKE ALL ON FUNCTION "public"."create_agent"(text, text, uuid, integer, integer, text[]) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."create_agent"(text, text, uuid, integer, integer, text[]) TO "anon", "authenticated", "postgres", "service_role";

GRANT EXECUTE ON FUNCTION "public"."is_member"(text, uuid) TO PUBLIC, "anon", "authenticated", "postgres", "service_role";
