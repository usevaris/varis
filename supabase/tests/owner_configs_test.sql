-- supabase/tests/owner_configs_test.sql
--
-- private.owner_configs holds what Varis decides about an owner. Only the two
-- security definer functions reach it, each checks membership, and the Stripe
-- customer is write-once. Members can rename their owner and change nothing
-- else on it.
--
-- throws_ok uses the four-argument form with ::text casts, as in
-- invocation_test.sql.

begin;

select plan (14);

-- Reachability ---------------------------------------------------------------

select has_table ('private', 'owner_configs', 'owner_configs exists in private');

select ok (
  (select relrowsecurity from pg_class where oid = 'private.owner_configs'::regclass),
  'row level security is enabled'
);

select ok (
  not has_table_privilege ('service_role', 'private.owner_configs', 'select'),
  'service_role cannot read owner_configs directly'
);

select ok (
  not has_function_privilege ('authenticated', 'public.owner_stripe_customer_id(text, uuid)', 'execute')
  and not has_function_privilege ('authenticated', 'public.set_owner_stripe_customer_id(text, uuid, text)', 'execute'),
  'signed-in users cannot call the functions'
);

select ok (
  has_column_privilege ('authenticated', 'public.owners', 'name', 'update'),
  'members can rename their owner'
);

select ok (
  not has_column_privilege ('authenticated', 'public.owners', 'id', 'update')
  and not has_column_privilege ('authenticated', 'public.owners', 'created_at', 'update'),
  'members cannot change any other column on owners'
);

-- Fixtures -------------------------------------------------------------------

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-000000000001', 'one@test.usevaris.com'),
  ('00000000-0000-0000-0000-000000000002', 'two@test.usevaris.com');

create temporary table let_fixtures as
select
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-000000000001') as owner_one,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-000000000002') as owner_two;

-- Membership -----------------------------------------------------------------

select throws_ok (
  format (
    $$ select public.owner_stripe_customer_id (%L, '00000000-0000-0000-0000-000000000002') $$,
    (select owner_one from let_fixtures)
  ),
  '42501'::text,
  null::text,
  'a non-member cannot read the Stripe customer'
);

select throws_ok (
  format (
    $$ select public.set_owner_stripe_customer_id (%L, '00000000-0000-0000-0000-000000000002', 'cus_Attacker') $$,
    (select owner_one from let_fixtures)
  ),
  '42501'::text,
  null::text,
  'a non-member cannot set the Stripe customer'
);

-- The Stripe customer --------------------------------------------------------

select is (
  public.owner_stripe_customer_id (
    (select owner_one from let_fixtures), '00000000-0000-0000-0000-000000000001'
  ),
  null,
  'an owner that never topped up has no Stripe customer'
);

select is (
  public.set_owner_stripe_customer_id (
    (select owner_one from let_fixtures), '00000000-0000-0000-0000-000000000001', 'cus_First'
  ),
  'cus_First',
  'the first customer is recorded and returned'
);

select is (
  public.owner_stripe_customer_id (
    (select owner_one from let_fixtures), '00000000-0000-0000-0000-000000000001'
  ),
  'cus_First',
  'the recorded customer reads back'
);

select is (
  public.set_owner_stripe_customer_id (
    (select owner_one from let_fixtures), '00000000-0000-0000-0000-000000000001', 'cus_Second'
  ),
  'cus_First',
  'the customer is write-once: a second one is ignored and the first returned'
);

select throws_ok (
  format (
    $$ select public.set_owner_stripe_customer_id (%L, '00000000-0000-0000-0000-000000000002', 'cus_First') $$,
    (select owner_two from let_fixtures)
  ),
  '23505'::text,
  null::text,
  'two owners cannot share a Stripe customer'
);

select throws_ok (
  format (
    $$ select public.set_owner_stripe_customer_id (%L, '00000000-0000-0000-0000-000000000002', 'acct_NotACustomer') $$,
    (select owner_two from let_fixtures)
  ),
  '23514'::text,
  null::text,
  'only a Stripe customer ID is accepted'
);

select * from finish ();

rollback;
