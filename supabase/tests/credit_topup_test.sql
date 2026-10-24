-- supabase/tests/credit_topup_test.sql
--
-- credit_topup credits a processor payment exactly once, keyed by its
-- reference, and the balance rises once however many times it is called.
--
-- throws_ok uses the four-argument form with ::text casts, as in
-- invocation_test.sql.

begin;

select plan (13);

select ok (
  not has_function_privilege ('authenticated', 'public.credit_topup(text, integer, text)', 'execute'),
  'signed-in users cannot credit themselves'
);

select index_is_unique (
  'public', 'transactions', 'transactions_external_reference_idx',
  'a processor reference is recorded at most once'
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

create temporary table let_before as
select available_credits from public.balances
where owner_id = (select owner_one from let_fixtures);

-- Crediting ------------------------------------------------------------------

create temporary table let_first as
select * from public.credit_topup (
  (select owner_one from let_fixtures), 500000, 'pi_test_first'
);

select is (
  (select credited from let_first),
  true,
  'the first call credits the payment'
);

select is (
  (select credits || '/' || status || '/' || transaction_type
    from public.transactions where external_reference = 'pi_test_first'),
  '500000/settled/topup',
  'the payment lands as one settled topup row'
);

select is (
  (select available_credits from public.balances
    where owner_id = (select owner_one from let_fixtures)),
  (select available_credits + 520000 from let_before),
  'the balance rises by the credits, and the first top-up adds the $2 grant'
);

create temporary table let_again as
select * from public.credit_topup (
  (select owner_one from let_fixtures), 500000, 'pi_test_first'
);

select is (
  (select credited from let_again),
  false,
  'a repeat credits nothing'
);

select is (
  (select transaction_id from let_again),
  (select transaction_id from let_first),
  'a repeat reports the row already there'
);

select is (
  (select available_credits from public.balances
    where owner_id = (select owner_one from let_fixtures)),
  (select available_credits + 520000 from let_before),
  'the balance rose once, and the grant landed once'
);

-- Refusals -------------------------------------------------------------------

select throws_ok (
  format (
    $$ select * from public.credit_topup (%L, 500000, 'pi_test_first') $$,
    (select owner_two from let_fixtures)
  ),
  '23505'::text,
  null::text,
  'a known reference for another owner is a conflict, not a credit'
);

select throws_ok (
  format (
    $$ select * from public.credit_topup (%L, 1, 'pi_test_first') $$,
    (select owner_one from let_fixtures)
  ),
  '23505'::text,
  null::text,
  'a known reference with another amount is a conflict, not a credit'
);

select throws_ok (
  format (
    $$ select * from public.credit_topup (%L, 0, 'pi_test_zero') $$,
    (select owner_one from let_fixtures)
  ),
  '22023'::text,
  null::text,
  'a top-up must add credits'
);

select throws_ok (
  format (
    $$ insert into public.transactions (owner_id, transaction_type, credits, status, completed_at)
       values (%L, 'topup', 100, 'settled', now()) $$,
    (select owner_one from let_fixtures)
  ),
  '23514'::text,
  null::text,
  'a topup row without a payment reference is rejected'
);

select throws_ok (
  $$ update public.transactions set external_reference = 'pi_test_other'
     where external_reference = 'pi_test_first' $$,
  '23514'::text,
  null::text,
  'a payment reference cannot be changed once written'
);

select * from finish ();

rollback;
