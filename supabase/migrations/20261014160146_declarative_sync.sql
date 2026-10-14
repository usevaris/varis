SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."record_signup_utm"(uuid, text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."record_signup_utm"(uuid, text, text, text) FROM "authenticated";

CREATE OR REPLACE FUNCTION private.user_names (
  arg_metadata jsonb,
  OUT          first_name text,
  OUT          last_name text
)
  RETURNS record
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'pg_catalog'
  AS $function$
  with explicit as (
    select
      nullif(trim(arg_metadata ->> 'first_name'), '') as first_name,
      nullif(trim(arg_metadata ->> 'last_name'), '') as last_name
  ),
  full_name as (
    select regexp_replace(
      coalesce(
        nullif(trim(arg_metadata ->> 'full_name'), ''),
        nullif(trim(arg_metadata ->> 'name'), '')
      ),
      '\s+', ' ', 'g'
    ) as value
  )
  select
    case
      when e.first_name is not null or e.last_name is not null
        then e.first_name
      else split_part(f.value, ' ', 1)
    end,
    case
      when e.first_name is not null or e.last_name is not null
        then e.last_name
      else nullif(substr(f.value, length(split_part(f.value, ' ', 1)) + 2), '')
    end
  from explicit e, full_name f;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'auth'
  AS $function$
declare
  let_owner_id text;
  let_first_name text;
  let_last_name text;
  -- $2.00. One credit is $0.0001. Every granted credit spent on a paid service
  -- becomes a real provider payout, so this number is a liability per signup,
  -- not just a promotion.
  let_signup_grant_credits constant integer := 50000;
begin
  select n.first_name, n.last_name
  into let_first_name, let_last_name
  from private.user_names(new.raw_user_meta_data) n;

  insert into public.owners (name)
  values ('Untitled Workspace')
  returning id into let_owner_id;

  insert into public.users (
    id,
    email,
    first_name,
    last_name,
    signup_utm_source,
    signup_utm_medium,
    signup_utm_campaign
  )
  values (
    new.id,
    new.email,
    let_first_name,
    let_last_name,
    private.clean_signup_utm(new.raw_user_meta_data ->> 'utm_source'),
    private.clean_signup_utm(new.raw_user_meta_data ->> 'utm_medium'),
    private.clean_signup_utm(new.raw_user_meta_data ->> 'utm_campaign')
  );

  -- Must precede the grant: grant_signup_credits checks every owner this user
  -- belongs to, and it finds them through this row.
  insert into public.members (user_id, owner_id, role)
  values (new.id, let_owner_id, 'admin');

  -- Its own block, so a failure here rolls back only the grant. The exception
  -- handler opens a subtransaction; the three rows above are untouched.
  begin
    perform public.grant_signup_credits(
      let_owner_id,
      new.id,
      let_signup_grant_credits
    );
  exception when others then
    raise warning 'signup grant failed for user %: % (%)',
      new.id, sqlerrm, sqlstate;
  end;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.handle_user_updated()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'auth'
  AS $function$
declare
  let_first_name text;
  let_last_name text;
begin
  select n.first_name, n.last_name
  into let_first_name, let_last_name
  from private.user_names(new.raw_user_meta_data) n;

  update public.users
  set
    email = new.email,
    first_name = let_first_name,
    last_name = let_last_name
  where id = new.id;

  return new;
end;
$function$;

COMMENT ON FUNCTION "private"."user_names"(jsonb) IS 'First and last name from user metadata: first_name and last_name when set, otherwise full_name or name split at the first space.';

GRANT EXECUTE ON FUNCTION "private"."user_names"(jsonb) TO "postgres";
