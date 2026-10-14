-- handle_user_updated: keeps public.users in step with auth.users.
--
-- Supabase Auth owns email and user metadata. This projects both into the
-- public schema so the rest of the application can join against them without
-- reaching into auth.
--
-- Runs after update rather than instead of it, because auth.users is not yours
-- to modify. This function only mirrors.
--
-- The trigger carries a when clause, and that clause is load-bearing.
-- auth.users is written on every sign-in, every token refresh, and every
-- recovery attempt. Without the guard this function fires on all of them and
-- writes an identical row each time.
--
-- Deliberately does not touch created_at or id. Those come from signup and
-- never change. Nor the signup_utm_ columns: the metadata is user-editable,
-- so handle_new_user reads those once.
--
-- Names go through private.user_names, the same split as signup. GitHub
-- rewrites the metadata on every sign-in, so reading first_name alone here
-- would null a GitHub user's name the second time they signed in.

create function public.handle_user_updated()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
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
$$;

comment on function public.handle_user_updated() is
  'Mirrors email and name metadata from auth.users into public.users.';

-- Mirrors auth.users changes into public.users.
--
-- The when clause matters. auth.users is written on every sign-in, every token
-- refresh, and every password recovery. Without this guard the trigger fires on
-- all of them and rewrites an identical row each time.
--
-- Separate file from the function because pg-delta mis-parses a dollar-quoted
-- function body when another statement follows it in the same file.

create trigger on_auth_user_updated
  after update on auth.users
  for each row
  when (
    old.email is distinct from new.email
    or old.raw_user_meta_data is distinct from new.raw_user_meta_data
  )
  execute function public.handle_user_updated();