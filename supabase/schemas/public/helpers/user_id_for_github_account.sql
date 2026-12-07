-- user_id_for_github_account: the Varis user behind a GitHub account.
--
-- The GitHub publishing app's webhook names who pushed by GitHub's numeric
-- user ID (`sender.id`). Supabase Auth stores the same number as
-- auth.identities.provider_id on the user's GitHub identity, from a GitHub
-- sign-up or a later link. This matches the two.
--
-- Never matched on anything a user can edit: not raw_user_meta_data, which
-- carries a copy of provider_id that any signed-in user can rewrite, and not
-- the commit author email, which Git lets anyone set.
--
-- Returns null when no user has linked that account. Membership is the
-- caller's next check: this says who, not whether they may publish.
--
-- Takes text because provider_id is text; the caller passes the ID as a
-- string. service_role only.
create or replace function public.user_id_for_github_account(arg_github_user_id text)
returns uuid
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select i.user_id
  from auth.identities as i
  where i.provider = 'github'
    and i.provider_id = arg_github_user_id;
$$;

comment on function public.user_id_for_github_account(text) is
  'The user whose GitHub identity has this numeric GitHub user ID, or null.';
