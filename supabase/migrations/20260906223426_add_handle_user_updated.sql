SET local check_function_bodies = off;

DROP TRIGGER "on_auth_user_created" ON "auth"."users";

CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'auth'
  AS $function$
declare
  let_owner_id text;
begin
  insert into public.owners (name)
  values ('Untitled Workspace')
  returning id into let_owner_id;

  insert into public.users (id, email, first_name, last_name)
  values (
    new.id,
    new.email,
    nullif(trim(new.raw_user_meta_data ->> 'first_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'last_name'), '')
  );

  insert into public.members (user_id, owner_id, role)
  values (new.id, let_owner_id, 'admin');

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.handle_user_updated()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'auth'
  AS $function$
begin
  update public.users
  set
    email = new.email,
    first_name = nullif(trim(new.raw_user_meta_data ->> 'first_name'), ''),
    last_name = nullif(trim(new.raw_user_meta_data ->> 'last_name'), '')
  where id = new.id;

  return new;
end;
$function$;

CREATE TRIGGER on_auth_user_updated
  AFTER UPDATE ON auth.users
  FOR EACH ROW
  WHEN ((((old.email)::text IS DISTINCT FROM (new.email)::text) OR (old.raw_user_meta_data IS DISTINCT FROM new.raw_user_meta_data)))
  EXECUTE FUNCTION public.handle_user_updated();

COMMENT ON FUNCTION "public"."handle_new_user"() IS 'Signup provisioning. Creates user, owner, and admin membership atomically.';

COMMENT ON FUNCTION "public"."handle_user_updated"() IS 'Mirrors email and name metadata from auth.users into public.users.';

GRANT EXECUTE ON FUNCTION "public"."handle_user_updated"() TO PUBLIC, "anon", "authenticated", "postgres", "service_role";
