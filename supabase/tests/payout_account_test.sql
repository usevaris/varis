-- supabase/tests/payout_account_test.sql
--
-- The owner's Stripe connected account (M5). Members read it and record it
-- once; only Stripe's reports, through set_payouts_status, move its status.
--
-- throws_ok uses the four-argument form with ::text casts, as in
-- invocation_test.sql.

begin;

select plan (24);

-- Reachability ---------------------------------------------------------------

select ok (
  not has_function_privilege ('authenticated', 'public.owner_payout_account(text, uuid, timestamptz)', 'execute')
  and not has_function_privilege ('authenticated', 'public.set_owner_stripe_account_id(text, uuid, text)', 'execute')
  and not has_function_privilege ('authenticated', 'public.set_payouts_status(text, text, text)', 'execute'),
  'signed-in users cannot call the functions'
);

select ok (
  not has_function_privilege ('anon', 'public.set_payouts_status(text, text, text)', 'execute'),
  'anonymous callers cannot move a payouts status'
);

select ok (
  has_function_privilege ('service_role', 'public.set_payouts_status(text, text, text)', 'execute'),
  'service_role can, for the webhook'
);

-- Fixtures -------------------------------------------------------------------

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-000000000001', 'one@test.usevaris.com'),
  ('00000000-0000-0000-0000-000000000002', 'two@test.usevaris.com'),
  ('00000000-0000-0000-0000-000000000003', 'three@test.usevaris.com');

create temporary table let_fixtures as
select
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-000000000001') as owner_one,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-000000000002') as owner_two,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-000000000003') as owner_three;

-- Membership -----------------------------------------------------------------

select throws_ok (
  format (
    $$ select * from public.owner_payout_account (%L, '00000000-0000-0000-0000-000000000002', now ()) $$,
    (select owner_one from let_fixtures)
  ),
  '42501'::text,
  null::text,
  'a non-member cannot read the payout account'
);

select throws_ok (
  format (
    $$ select public.set_owner_stripe_account_id (%L, '00000000-0000-0000-0000-000000000002', 'acct_Attacker') $$,
    (select owner_one from let_fixtures)
  ),
  '42501'::text,
  null::text,
  'a non-member cannot set the payout account'
);

-- Before onboarding ----------------------------------------------------------

select results_eq (
  format (
    $$ select stripe_account_id, payouts_status from public.owner_payout_account (%L, '00000000-0000-0000-0000-000000000001', now ()) $$,
    (select owner_one from let_fixtures)
  ),
  $$ values (null::text, 'not_started'::text) $$,
  'an owner with no config row is not_started with no account'
);

-- A top-up creates the config row without an account; it still reads as
-- not_started.
select public.set_owner_stripe_customer_id (
  (select owner_two from let_fixtures), '00000000-0000-0000-0000-000000000002', 'cus_Two'
);

select results_eq (
  format (
    $$ select stripe_account_id, payouts_status from public.owner_payout_account (%L, '00000000-0000-0000-0000-000000000002', now ()) $$,
    (select owner_two from let_fixtures)
  ),
  $$ values (null::text, 'not_started'::text) $$,
  'an owner that only topped up is still not_started'
);

-- Recording the account ------------------------------------------------------

select is (
  public.set_owner_stripe_account_id (
    (select owner_one from let_fixtures), '00000000-0000-0000-0000-000000000001', 'acct_First'
  ),
  'acct_First',
  'the first account is recorded and returned'
);

select results_eq (
  format (
    $$ select stripe_account_id, payouts_status from public.owner_payout_account (%L, '00000000-0000-0000-0000-000000000001', now ()) $$,
    (select owner_one from let_fixtures)
  ),
  $$ values ('acct_First'::text, 'pending'::text) $$,
  'recording an account moves the owner to pending'
);

select throws_ok (
  format (
    $$ select public.set_owner_stripe_account_id (%L, '00000000-0000-0000-0000-000000000002', 'acct_First') $$,
    (select owner_two from let_fixtures)
  ),
  '23505'::text,
  null::text,
  'two owners cannot share an account'
);

select is (
  public.set_owner_stripe_account_id (
    (select owner_two from let_fixtures), '00000000-0000-0000-0000-000000000002', 'acct_Two'
  ),
  'acct_Two',
  'an owner with a customer row can record an account too'
);

select is (
  (select stripe_customer_id from private.owner_configs
    where owner_id = (select owner_two from let_fixtures)),
  'cus_Two',
  'recording the account keeps the Stripe customer'
);

-- Status changes -------------------------------------------------------------

select is (
  public.set_payouts_status ('acct_First', 'verified', 'US'),
  (select owner_one from let_fixtures),
  'a Stripe report moves the status and names the owner'
);

select is (
  public.set_owner_stripe_account_id (
    (select owner_one from let_fixtures), '00000000-0000-0000-0000-000000000001', 'acct_Second'
  ),
  'acct_First',
  'the account is write-once: a second one is ignored and the first returned'
);

select results_eq (
  format (
    $$ select stripe_account_id, payouts_status from public.owner_payout_account (%L, '00000000-0000-0000-0000-000000000001', now ()) $$,
    (select owner_one from let_fixtures)
  ),
  $$ values ('acct_First'::text, 'verified'::text) $$,
  'a repeated record leaves a verified status alone'
);

select is (
  public.set_payouts_status ('acct_Unknown', 'verified', 'US'),
  null,
  'an account Varis never recorded changes nothing and names no owner'
);

select throws_ok (
  $$ select public.set_payouts_status ('acct_First', 'not_started', null) $$,
  '22023'::text,
  null::text,
  'a status cannot go back to not_started'
);

-- Country --------------------------------------------------------------------

select is (
  (select payout_country from private.owner_configs where stripe_account_id = 'acct_First'),
  'US'::text,
  'the country is recorded with the status'
);

select is (
  public.set_payouts_status ('acct_First', 'restricted', null),
  (select owner_one from let_fixtures),
  'a report with no country still moves the status'
);

select is (
  (select row (payouts_status, payout_country)::text from private.owner_configs
    where stripe_account_id = 'acct_First'),
  row ('restricted'::text, 'US'::text)::text,
  'and keeps the recorded country'
);

select throws_ok (
  $$ select public.set_payouts_status ('acct_First', 'verified', 'GB') $$,
  '23505'::text,
  null::text,
  'a recorded country never changes'
);

select throws_ok (
  $$ select public.set_payouts_status ('acct_First', 'verified', 'us') $$,
  '22023'::text,
  null::text,
  'a country is two uppercase letters'
);

-- Shape ----------------------------------------------------------------------

select throws_ok (
  $$ insert into private.owner_configs (owner_id, payouts_status)
     select owner_three, 'pending' from let_fixtures $$,
  '23514'::text,
  null::text,
  'a status other than not_started needs an account'
);

select throws_ok (
  format (
    $$ select public.set_owner_stripe_account_id (%L, '00000000-0000-0000-0000-000000000003', 'cus_NotAnAccount') $$,
    (select owner_three from let_fixtures)
  ),
  '23514'::text,
  null::text,
  'only a Stripe account ID is accepted'
);

select * from finish ();

rollback;
