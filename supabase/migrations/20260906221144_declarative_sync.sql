SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'auth'
  AS $function$ declare let_owner_id text;

let_workspace_name text;

begin let_workspace_name := 'Untitled Workspace';

insert into
  public.owners (name)
values
  (let_workspace_name) returning id into let_owner_id;

insert into
  public.users (id, email)
values
  (new.id, new.email);

insert into
  public.members (user_id, owner_id, role)
values
  (new.id, let_owner_id, 'admin');

return new;

end;
$function$;
