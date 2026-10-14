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
-- Then the signup grant, which is deliberately NOT part of that guarantee. A
-- user without a grant can still do everything; a user without an owner can do
-- nothing. So a grant failure is logged and swallowed rather than allowed to
-- fail the signup: a ledger bug should cost one user their credits, not block
-- every account created until it is fixed.
--
-- The grant lands on this first owner, which is the user's personal workspace.
-- If they later join a company workspace, the grant stays here for their own
-- use, and grant_signup_credits refuses a second one on any owner they belong
-- to.
--
-- The owner name is fixed rather than derived. Deriving from an email local
-- part produces 'G Okafor99s workspace' often enough to be embarrassing, and
-- the dashboard lets them rename it in one field.
--
-- Name metadata is best effort. An email signup carries first_name and
-- last_name; a GitHub signup carries a full name, which private.user_names
-- splits. Both nulls are a valid outcome.
--
-- The utm_ metadata is the first marketing touch, put there by the sign-up
-- form from the varis_utm cookie. The metadata is user-editable, so it is read
-- here once and never again: handle_user_updated does not mirror it.
--
-- If this function is wrong, every account created afterward is broken. That is
-- why the test ships alongside it.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  let_owner_id text;
  let_first_name text;
  let_last_name text;
  -- $2.00. One credit is $0.0001. Every granted credit spent on a paid service
  -- becomes a real provider payout, so this number is a liability per signup,
  -- not just a promotion.
  let_signup_grant_credits constant integer := 50000;
begin
  select n.first_name, n.last_name
  into let_first_name, let_last_name
  from private.user_names(new.raw_user_meta_data) n;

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
    let_first_name,
    let_last_name,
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
$$;

comment on function public.handle_new_user() is
  'Signup provisioning. Creates user, owner, and admin membership atomically, then grants signup credits best-effort.';

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();