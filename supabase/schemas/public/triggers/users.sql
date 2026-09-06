-- Fires handle_new_user on every signup. Split from the function file because
-- pg-delta mis-parses a dollar-quoted body when another statement follows it.
create trigger on_auth_user_created
after
insert
  on auth.users for each row execute function public.handle_new_user();