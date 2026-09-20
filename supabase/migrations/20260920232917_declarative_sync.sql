SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."check_invocation_allowed"(text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."check_invocation_allowed"(text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."fail_invocation_credits"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."fail_invocation_credits"(text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."hold_invocation_credits"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."hold_invocation_credits"(text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."reverse_invocation"(text, text, text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."reverse_invocation"(text, text, text) FROM "authenticated";

REVOKE ALL ON FUNCTION "public"."settle_invocation"(text) FROM "anon";

REVOKE ALL ON FUNCTION "public"."settle_invocation"(text) FROM "authenticated";

DROP FUNCTION "public"."grant_signup_credits"(text, text, integer);

CREATE OR REPLACE FUNCTION public.grant_signup_credits (
  arg_owner_id text,
  arg_user_id  uuid,
  arg_credits  integer
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_transaction_id text;
begin
  if arg_credits <= 0 then
    raise exception 'grant_must_be_positive' using errcode = '22023';
  end if;

  perform 1 from public.owners where id = arg_owner_id for update;

  -- Already granted on this owner.
  if exists (
    select 1 from public.transactions
    where owner_id = arg_owner_id and transaction_type = 'grant'
  ) then
    return null;
  end if;

  -- Already granted on another of this user's owners. Checking every owner
  -- they belong to is what makes the limit hold however many they accumulate.
  --
  -- CONFIRM the members table and its columns before applying. If membership
  -- is modelled differently, this is the query to fix.
  if exists (
    select 1
    from public.transactions as t
    join public.members as m on m.owner_id = t.owner_id
    where m.user_id = arg_user_id
      and t.transaction_type = 'grant'
  ) then
    return null;
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, status, completed_at
  )
  values (arg_owner_id, 'grant', arg_credits, 'settled', now())
  returning id into let_transaction_id;

  return let_transaction_id;
end;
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

  insert into public.users (id, email, first_name, last_name)
  values (
    new.id,
    new.email,
    nullif(trim(new.raw_user_meta_data ->> 'first_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'last_name'), '')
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

COMMENT ON FUNCTION "public"."grant_signup_credits"(text, uuid, integer) IS 'Signup credits, once per human across every owner they belong to. Returns null when already granted.';

COMMENT ON FUNCTION "public"."handle_new_user"() IS 'Signup provisioning. Creates user, owner, and admin membership atomically, then grants signup credits best-effort.';

REVOKE ALL ON FUNCTION "public"."grant_signup_credits"(text, uuid, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."grant_signup_credits"(text, uuid, integer) TO "postgres", "service_role";
