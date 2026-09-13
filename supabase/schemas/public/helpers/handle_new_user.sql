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
-- The owner name is fixed rather than derived. Deriving from an email local
-- part produces 'G Okafor99s workspace' often enough to be embarrassing, and
-- the dashboard lets them rename it in one field.
--
-- Name metadata is best effort. An email signup carries none, an OAuth signup
-- carries whatever the provider sends under varying keys. Both nulls are a
-- valid outcome.
--
-- If this function is wrong, every account created afterward is broken. That is
-- why the test ships alongside it.

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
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
$$;

comment on function public.handle_new_user() is
  'Signup provisioning. Creates user, owner, and admin membership atomically.';

-- Signup provisioning: creates user, owner, and admin membership atomically.
drop trigger if exists on_auth_user_created on auth.users;
 
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();
 