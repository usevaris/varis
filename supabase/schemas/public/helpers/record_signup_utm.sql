-- record_signup_utm: the first marketing touch for a GitHub signup.
--
-- An email signup carries its utm_ tags in user metadata, and handle_new_user
-- stores them. signInWithOAuth takes no metadata, so the OAuth callback route
-- calls this once the session exists, with the tags from the varis_utm cookie.
--
-- It writes only to a row created in the last ten minutes whose three columns
-- are all still null. The callback runs on every GitHub sign-in, not just the
-- first, so without the age check an existing user who clicked a tagged link
-- would be counted as a new signup from it.
--
-- Takes the user as an argument and runs as service_role, like create_agent:
-- the route reads the user from the session it just exchanged, never from the
-- request. Returns whether a row changed.

create function public.record_signup_utm(
  arg_user_id uuid,
  arg_utm_source text,
  arg_utm_medium text,
  arg_utm_campaign text
)
returns boolean
language plpgsql
security definer
set search_path = public, private
as $$
declare
  let_updated integer;
begin
  update public.users
  set
    signup_utm_source = private.clean_signup_utm(arg_utm_source),
    signup_utm_medium = private.clean_signup_utm(arg_utm_medium),
    signup_utm_campaign = private.clean_signup_utm(arg_utm_campaign)
  where id = arg_user_id
    and created_at > now() - interval '10 minutes'
    and signup_utm_source is null
    and signup_utm_medium is null
    and signup_utm_campaign is null;

  get diagnostics let_updated = row_count;
  return let_updated > 0;
end;
$$;

comment on function public.record_signup_utm(uuid, text, text, text) is
  'Stores the first-touch utm_ tags on a just-created user whose tags are all null. service_role only.';
