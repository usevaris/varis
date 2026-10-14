SET local check_function_bodies = off;

ALTER TABLE "public"."users"
  ADD COLUMN "signup_utm_source" text;

ALTER TABLE "public"."users"
  ADD COLUMN "signup_utm_medium" text;

ALTER TABLE "public"."users"
  ADD COLUMN "signup_utm_campaign" text;

CREATE OR REPLACE FUNCTION private.clean_signup_utm (
  arg_value text
)
  RETURNS text
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'pg_catalog'
  AS $function$
  select left(nullif(lower(trim(arg_value)), ''), 100);
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'auth'
  AS $function$
declare
  let_owner_id text;
  -- $2.00. One credit is $0.0001. Every granted credit spent on a paid service
  -- becomes a real provider payout, so this number is a liability per signup,
  -- not just a promotion.
  let_signup_grant_credits constant integer := 50000;
begin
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
    nullif(trim(new.raw_user_meta_data ->> 'first_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'last_name'), ''),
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

CREATE OR REPLACE FUNCTION public.record_signup_utm (
  arg_user_id      uuid,
  arg_utm_source   text,
  arg_utm_medium   text,
  arg_utm_campaign text
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private'
  AS $function$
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
$function$;

ALTER TABLE "public"."users"
  ADD CONSTRAINT "users_signup_utm_campaign_check" CHECK ((char_length(signup_utm_campaign) <= 100));

ALTER TABLE "public"."users"
  ADD CONSTRAINT "users_signup_utm_medium_check" CHECK ((char_length(signup_utm_medium) <= 100));

ALTER TABLE "public"."users"
  ADD CONSTRAINT "users_signup_utm_source_check" CHECK ((char_length(signup_utm_source) <= 100));

COMMENT ON FUNCTION "private"."clean_signup_utm"(text) IS 'Trims, lowercases, and cuts a utm_ tag to 100 characters; blank becomes null.';

COMMENT ON FUNCTION "public"."record_signup_utm"(uuid, text, text, text) IS 'Stores the first-touch utm_ tags on a just-created user whose tags are all null. service_role only.';

GRANT EXECUTE ON FUNCTION "private"."clean_signup_utm"(text) TO "postgres";

REVOKE ALL ON FUNCTION "public"."record_signup_utm"(uuid, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."record_signup_utm"(uuid, text, text, text) TO "postgres", "service_role";
