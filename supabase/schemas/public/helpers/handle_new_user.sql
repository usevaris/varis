-- handle_new_user: turns a verified human into an actor.
--
-- Supabase Auth owns authentication. This is the step after it.
--
-- Provisions three rows: a user, an owner, and an admin membership linking
-- them. All three, or none. The function runs inside the same transaction as
-- the auth.users insert, so a failure here fails the whole signup. That is the
-- behavior you want. A user with no owner is a broken account with no repair
-- path, and it would be invisible until they tried to publish something.
--
-- If this function is wrong, every account created afterward is broken. That is
-- why the test ships alongside it.
create function public.handle_new_user() returns trigger language plpgsql security definer
set
  search_path = public,
  auth as $ $ declare let_owner_id text;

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

$ $;