-- supabase/tests/provider_payout_test.sql
--
-- The monthly transfer's ledger side (Phase T): what is transferable, the
-- held payout written before Stripe is called, and its settle or fail.
--
-- The hold period, the minimum, and the payout fee are the caller's
-- constants, passed as arguments: a cutoff 14 days back, a fee of 30,000
-- credits ($3) plus 1%, and a minimum of 250,000 credits ($25). The job
-- passes $50 today; the function only needs some minimum to test against.
-- A $25 payout is a $3.25 fee and a $21.75 transfer: 217,500. Earnings are written
-- directly, with chosen settle times, because settle_invocation always stamps
-- now().
--
-- throws_ok uses the four-argument form with ::text casts, as in
-- invocation_test.sql.

begin;

select plan (60);

-- Reachability ---------------------------------------------------------------

select ok (
  not has_function_privilege ('authenticated', 'public.transferable_earnings(timestamptz)', 'execute')
  and not has_function_privilege ('authenticated', 'public.record_payout(text, date, timestamptz, bigint, bigint, integer)', 'execute')
  and not has_function_privilege ('authenticated', 'public.settle_payout(text, text)', 'execute')
  and not has_function_privilege ('authenticated', 'public.fail_payout(text, text)', 'execute')
  and not has_function_privilege ('authenticated', 'public.held_payouts()', 'execute')
  and not has_function_privilege ('authenticated', 'public.reverse_payout(text, integer, text)', 'execute'),
  'signed-in users cannot call the payout functions'
);

select ok (
  not has_function_privilege ('anon', 'public.record_payout(text, date, timestamptz, bigint, bigint, integer)', 'execute')
  and not has_function_privilege ('anon', 'public.settle_payout(text, text)', 'execute'),
  'anonymous callers cannot record or settle a payout'
);

select ok (
  has_function_privilege ('service_role', 'public.transferable_earnings(timestamptz)', 'execute')
  and has_function_privilege ('service_role', 'public.record_payout(text, date, timestamptz, bigint, bigint, integer)', 'execute')
  and has_function_privilege ('service_role', 'public.settle_payout(text, text)', 'execute')
  and has_function_privilege ('service_role', 'public.fail_payout(text, text)', 'execute')
  and has_function_privilege ('service_role', 'public.held_payouts()', 'execute')
  and has_function_privilege ('service_role', 'public.reverse_payout(text, integer, text)', 'execute'),
  'service_role can, for the transfer job'
);

-- Fixtures -------------------------------------------------------------------
--
-- Provider A, B, E, and F are verified; C is not. D is the consumer whose
-- agent made every call.

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-00000000000a', 'payout-a@test.usevaris.com'),
  ('00000000-0000-0000-0000-00000000000b', 'payout-b@test.usevaris.com'),
  ('00000000-0000-0000-0000-00000000000c', 'payout-c@test.usevaris.com'),
  ('00000000-0000-0000-0000-00000000000d', 'payout-d@test.usevaris.com'),
  ('00000000-0000-0000-0000-00000000000e', 'payout-e@test.usevaris.com'),
  ('00000000-0000-0000-0000-00000000000f', 'payout-f@test.usevaris.com');

create temporary table let_fixtures as
select
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-00000000000a') as owner_a,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-00000000000b') as owner_b,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-00000000000c') as owner_c,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-00000000000d') as owner_d,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-00000000000e') as owner_e,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-00000000000f') as owner_f,
  now () - interval '14 days' as cutoff,
  date_trunc ('month', now ())::date as this_month,
  (date_trunc ('month', now ()) + interval '1 month')::date as next_month;

insert into private.owner_configs (owner_id, stripe_account_id, payouts_status)
select owner_a, 'acct_PayoutA', 'verified' from let_fixtures
union all
select owner_b, 'acct_PayoutB', 'verified' from let_fixtures
union all
select owner_c, 'acct_PayoutC', 'pending' from let_fixtures
union all
select owner_e, 'acct_PayoutE', 'verified' from let_fixtures
union all
select owner_f, 'acct_PayoutF', 'verified' from let_fixtures
on conflict (owner_id) do update
  set stripe_account_id = excluded.stripe_account_id,
      payouts_status = excluded.payouts_status;

insert into public.agents (id, owner_id, name)
select 'var_agnt_payouttest0001', owner_d, 'Payout agent' from let_fixtures;

insert into public.services (
  id, owner_id, created_by_user_id, name, slug, status, service_type,
  price_credits, endpoint_url, input_schema, output_schema
)
select
  'var_serv_payouttest0001', owner_a, '00000000-0000-0000-0000-00000000000a',
  'Payout service', 'payout-service', 'published', 'tool', 10000,
  'https://example.test/invoke', '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb
from let_fixtures;

-- One successful call and its net earning for a provider, settled at a
-- chosen moment. No fee, so the earning is exactly arg_credits.
create function pg_temp.add_earning (
  arg_owner_id text,
  arg_credits integer,
  arg_settled_at timestamptz
)
returns text
language plpgsql
as $$
declare
  let_invocation_id text;
begin
  insert into public.invocations (
    agent_owner_id, agent_id, service_id, provider_owner_id,
    request_id, idempotency_key, price_credits, status, completed_at
  )
  select
    owner_d, 'var_agnt_payouttest0001', 'var_serv_payouttest0001', arg_owner_id,
    gen_random_uuid ()::text, gen_random_uuid ()::text, arg_credits,
    'success', arg_settled_at
  from let_fixtures
  returning id into let_invocation_id;

  -- The buyer's charge and the provider's earning, as settlement writes
  -- them: every earning has a charge behind it.
  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, invocation_id, acting_agent_id, completed_at
  )
  select owner_d, 'invocation', -arg_credits, arg_credits, 0,
    'settled', let_invocation_id, 'var_agnt_payouttest0001', arg_settled_at
  from let_fixtures;

  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, invocation_id, completed_at
  )
  values (
    arg_owner_id, 'earning', arg_credits, arg_credits, 0,
    'settled', let_invocation_id, arg_settled_at
  );

  return let_invocation_id;
end;
$$;

create function pg_temp.transferable (arg_owner_id text, arg_cutoff timestamptz)
returns bigint
language sql
as $$
  select coalesce (
    (select transferable_credits from public.transferable_earnings (arg_cutoff)
      where owner_id = arg_owner_id),
    0
  );
$$;

-- Provider A: $20 settled well before the cutoff, $5 exactly at it, $3 one
-- second after it, and $4 old but about to be refunded.
select pg_temp.add_earning (owner_a, 200000, cutoff - interval '1 day') from let_fixtures;
select pg_temp.add_earning (owner_a, 50000, cutoff) from let_fixtures;
select pg_temp.add_earning (owner_a, 30000, cutoff + interval '1 second') from let_fixtures;

create temporary table let_refunded as
select pg_temp.add_earning (owner_a, 40000, cutoff - interval '2 days') as invocation_id
from let_fixtures;

-- The hold period ------------------------------------------------------------

select is (
  pg_temp.transferable ((select owner_a from let_fixtures), (select cutoff from let_fixtures)),
  290000::bigint,
  'earnings exactly 14 days old count; one second younger does not'
);

select is (
  pg_temp.transferable (
    (select owner_a from let_fixtures),
    (select cutoff - interval '1 second' from let_fixtures)
  ),
  240000::bigint,
  'an earning one second short of 14 days old waits'
);

-- Reversals ------------------------------------------------------------------

select public.reverse_invocation ((select invocation_id from let_refunded), 'test refund');

select is (
  pg_temp.transferable ((select owner_a from let_fixtures), (select cutoff from let_fixtures)),
  250000::bigint,
  'a reversed earning is excluded, though the reversal is younger than the hold'
);

-- The minimum ----------------------------------------------------------------

-- Provider B: $24.995, which rounds down to $24.99 because Stripe moves whole
-- cents.
select pg_temp.add_earning (owner_b, 249950, cutoff - interval '3 days') from let_fixtures;

select is (
  pg_temp.transferable ((select owner_b from let_fixtures), (select cutoff from let_fixtures)),
  249900::bigint,
  'transferable rounds down to whole cents'
);

select is (
  (select count (*) from public.record_payout (
    (select owner_b from let_fixtures), (select this_month from let_fixtures),
    (select cutoff from let_fixtures), 250000, 30000, 1)),
  0::bigint,
  '$24.99 is below the $25 minimum and records no payout'
);

select is (
  (select count (*) from public.transactions
    where owner_id = (select owner_b from let_fixtures) and transaction_type = 'payout'),
  0::bigint,
  'and writes nothing'
);

select pg_temp.add_earning (owner_b, 50, cutoff - interval '3 days') from let_fixtures;

create temporary table let_b_first as
select * from public.record_payout (
  (select owner_b from let_fixtures), (select this_month from let_fixtures),
  (select cutoff from let_fixtures), 250000, 30000, 1);

select is (
  (select payout_credits from let_b_first),
  217500::bigint,
  '$25.00 meets the minimum and transfers $21.75 after the fee'
);

-- Recording and rerunning ----------------------------------------------------

create temporary table let_a_first as
select * from public.record_payout (
  (select owner_a from let_fixtures), (select this_month from let_fixtures),
  (select cutoff from let_fixtures), 250000, 30000, 1);

select is (
  (select row (payout_credits, payout_status, transfer_id, created)::text from let_a_first),
  row (217500::bigint, 'hold'::text, null::text, true)::text,
  'a payout is recorded on hold, with no transfer yet'
);

select is (
  (select row (credits, gross_credits, fee_credits)::text from public.transactions
    where id = (select payout_id from let_a_first)),
  row (-250000, 250000, 32500)::text,
  'the payout row takes the gross from earnings and records the fee'
);

select is (
  (select payout_key from let_a_first),
  format ('payout:%s:%s', (select owner_a from let_fixtures),
    to_char ((select this_month from let_fixtures), 'YYYY-MM')),
  'keyed payout:<owner_id>:<YYYY-MM>'
);

select is (
  (select row (payout_id, created)::text from public.record_payout (
    (select owner_a from let_fixtures), (select this_month from let_fixtures),
    (select cutoff from let_fixtures), 250000, 30000, 1)),
  row ((select payout_id from let_a_first), false)::text,
  'a rerun in the same month returns the same payout and creates nothing'
);

select is (
  (select count (*) from public.transactions
    where owner_id = (select owner_a from let_fixtures) and transaction_type = 'payout'),
  1::bigint,
  'one payout row for the month'
);

select is (
  pg_temp.transferable ((select owner_a from let_fixtures), (select cutoff from let_fixtures)),
  0::bigint,
  'a held payout covers its earnings at once'
);

select is (
  (select row (settled_earnings, available_earnings)::text from public.balances
    where owner_id = (select owner_a from let_fixtures)),
  row (280000::bigint, 30000::bigint)::text,
  'while held, the earnings are still owed but no longer available'
);

select is (
  (select row (payout_id, payout_credits, payout_key, stripe_account_id)::text
    from public.held_payouts () where owner_id = (select owner_a from let_fixtures)),
  row ((select payout_id from let_a_first), 217500::bigint,
    (select payout_key from let_a_first), 'acct_PayoutA'::text)::text,
  'a held payout is listed with its account and transfer, for the next run to retry'
);

-- Settling -------------------------------------------------------------------

select is (
  public.settle_payout ((select payout_id from let_a_first), 'tr_PayoutA1'),
  true,
  'a held payout settles with its transfer'
);

select is (
  (select row (status, external_reference)::text from public.transactions
    where id = (select payout_id from let_a_first)),
  row ('settled'::text, 'tr_PayoutA1'::text)::text,
  'and carries the transfer ID'
);

select is (
  (select count (*) from public.held_payouts ()
    where owner_id = (select owner_a from let_fixtures)),
  0::bigint,
  'a settled payout is no longer held'
);

select is (
  public.settle_payout ((select payout_id from let_a_first), 'tr_PayoutA1'),
  false,
  'settling again with the same transfer changes nothing'
);

select throws_ok (
  format ($$ select public.settle_payout (%L, 'tr_Other') $$, (select payout_id from let_a_first)),
  '23505'::text,
  null::text,
  'a second transfer for one payout is refused'
);

select throws_ok (
  format ($$ select public.fail_payout (%L, 'late failure') $$, (select payout_id from let_a_first)),
  '23514'::text,
  null::text,
  'a settled payout cannot fail'
);

select is (
  (select settled_earnings from public.balances
    where owner_id = (select owner_a from let_fixtures)),
  30000::bigint,
  'once settled, only the young earnings are still owed'
);

-- Next month: covered earnings are never counted twice -----------------------

select is (
  pg_temp.transferable ((select owner_a from let_fixtures), now ()),
  30000::bigint,
  'a later run counts only earnings no payout has covered'
);

select is (
  (select count (*) from public.record_payout (
    (select owner_a from let_fixtures), (select next_month from let_fixtures),
    now (), 250000, 30000, 1)),
  0::bigint,
  'and $3 left over is below the minimum next month'
);

-- Failing --------------------------------------------------------------------

select is (
  public.fail_payout ((select payout_id from let_b_first), 'insufficient platform balance'),
  true,
  'a held payout fails with a reason'
);

select is (
  public.fail_payout ((select payout_id from let_b_first), 'insufficient platform balance'),
  false,
  'failing it again changes nothing'
);

select is (
  (select count (*) from public.held_payouts ()
    where owner_id = (select owner_b from let_fixtures)),
  0::bigint,
  'a failed payout is no longer held'
);

select throws_ok (
  format ($$ select public.settle_payout (%L, 'tr_TooLate') $$, (select payout_id from let_b_first)),
  '23514'::text,
  null::text,
  'a failed payout cannot settle'
);

select is (
  pg_temp.transferable ((select owner_b from let_fixtures), (select cutoff from let_fixtures)),
  250000::bigint,
  'a failed payout returns its earnings'
);

select is (
  (select row (payout_status, created)::text from public.record_payout (
    (select owner_b from let_fixtures), (select this_month from let_fixtures),
    (select cutoff from let_fixtures), 250000, 30000, 1)),
  row ('failed'::text, false)::text,
  'a rerun in the same month finds the failed payout and pays nothing'
);

select is (
  (select row (payout_credits, created)::text from public.record_payout (
    (select owner_b from let_fixtures), (select next_month from let_fixtures),
    (select cutoff from let_fixtures), 250000, 30000, 1)),
  row (217500::bigint, true)::text,
  'next month picks the failed amount up'
);

-- The earnings panel's read --------------------------------------------------

select is (
  (select row (transferable_credits, last_payout_credits, last_payout_status)::text
    from public.owner_payout_account (
      (select owner_a from let_fixtures), '00000000-0000-0000-0000-00000000000a',
      (select cutoff from let_fixtures))),
  row (0::bigint, 217500::bigint, 'settled'::text)::text,
  'the panel reads nothing transferable after a settled payout, and what it transferred as the last'
);

select is (
  (select row (transferable_credits, last_payout_credits, last_payout_status)::text
    from public.owner_payout_account (
      (select owner_b from let_fixtures), '00000000-0000-0000-0000-00000000000b',
      (select cutoff from let_fixtures))),
  row (0::bigint, 217500::bigint, 'hold'::text)::text,
  'the last payout is the newest: next month''s, on hold, which covers the failed one''s earnings'
);

-- Eligibility and arguments --------------------------------------------------

select pg_temp.add_earning (owner_c, 300000, cutoff - interval '1 day') from let_fixtures;

select throws_ok (
  format ($$ select * from public.record_payout (%L, %L, %L, 250000, 30000, 1) $$,
    (select owner_c from let_fixtures), (select this_month from let_fixtures),
    (select cutoff from let_fixtures)),
  '23514'::text,
  null::text,
  'an owner without a verified account is never recorded'
);

select throws_ok (
  format ($$ select * from public.record_payout (%L, %L, %L, 250000, 30000, 1) $$,
    (select owner_a from let_fixtures), (select this_month + 1 from let_fixtures),
    (select cutoff from let_fixtures)),
  '22023'::text,
  null::text,
  'a period that does not start a month is refused'
);

select throws_ok (
  format ($$ select * from public.record_payout (%L, %L, %L, 250000, -1, 1) $$,
    (select owner_a from let_fixtures), (select next_month from let_fixtures),
    (select cutoff from let_fixtures)),
  '22023'::text,
  null::text,
  'a negative flat fee is refused'
);

select throws_ok (
  format ($$ select * from public.record_payout (%L, %L, %L, 250000, 30000, 101) $$,
    (select owner_a from let_fixtures), (select next_month from let_fixtures),
    (select cutoff from let_fixtures)),
  '22023'::text,
  null::text,
  'a percentage above 100% is refused'
);

-- The fee --------------------------------------------------------------------

-- Provider E: exactly $50.
select pg_temp.add_earning (owner_e, 500000, cutoff - interval '1 day') from let_fixtures;

create temporary table let_e_first as
select * from public.record_payout (
  (select owner_e from let_fixtures), (select this_month from let_fixtures),
  (select cutoff from let_fixtures), 250000, 30000, 1);

select is (
  (select row (t.gross_credits, t.fee_credits, t.gross_credits - t.fee_credits)::text
    from public.transactions as t where t.id = (select payout_id from let_e_first)),
  row (500000, 35000, 465000)::text,
  'a $50 payout records gross $50, fee $3.50, and net $46.50'
);

select is (
  (select payout_credits from let_e_first),
  465000::bigint,
  'and returns $46.50 to transfer'
);

-- Provider F: $25.01, whose 1% is 2,501 credits. The fee is exact to the
-- credit; the transfer rounds down to the cent, and the rest stays earned.
select pg_temp.add_earning (owner_f, 250100, cutoff - interval '1 day') from let_fixtures;

create temporary table let_f_first as
select * from public.record_payout (
  (select owner_f from let_fixtures), (select this_month from let_fixtures),
  (select cutoff from let_fixtures), 250000, 30000, 1);

select is (
  (select row (t.gross_credits, t.fee_credits, (select payout_credits from let_f_first))::text
    from public.transactions as t where t.id = (select payout_id from let_f_first)),
  row (250001, 32501, 217500::bigint)::text,
  '$25.01 pays a 32,501 credit fee and transfers $21.75, taking only those'
);

select is (
  (select available_earnings from public.balances
    where owner_id = (select owner_f from let_fixtures)),
  99::bigint,
  'the 99 credits Stripe cannot move stay in earnings'
);

-- A failed Stripe transfer: the payout fails, fee and all.
select public.fail_payout ((select payout_id from let_e_first), 'account closed');

select is (
  (select row (settled_earnings, available_earnings)::text from public.balances
    where owner_id = (select owner_e from let_fixtures)),
  row (500000::bigint, 500000::bigint)::text,
  'a failed payout returns the whole gross to earnings'
);

select is (
  (select count (*) from public.transactions
    where parent_transaction_id = (select payout_id from let_e_first)),
  0::bigint,
  'a failed payout is a status, not a reversal row'
);

select is (
  (select coalesce (sum (fee_credits), 0) from public.transactions
    where owner_id = (select owner_e from let_fixtures) and status = 'settled'),
  0::bigint,
  'and its fee is never earned'
);

select throws_ok (
  format ($$ select * from public.record_payout (%L, %L, %L, 250000, 600000, 1) $$,
    (select owner_e from let_fixtures), (select next_month from let_fixtures),
    (select cutoff from let_fixtures)),
  '23514'::text,
  null::text,
  'a fee that swallows the payout is refused'
);

-- The guard ------------------------------------------------------------------

select throws_ok (
  format ($$ update public.transactions set external_reference = 'tr_Swap' where id = %L $$,
    (select payout_id from let_a_first)),
  '23514'::text,
  null::text,
  'a settled payout''s transfer cannot be changed'
);

select throws_ok (
  format ($$ update public.transactions set external_reference = 'tr_Sneak'
    where owner_id = %L and transaction_type = 'earning' $$,
    (select owner_a from let_fixtures)),
  '23514'::text,
  null::text,
  'no other row can gain a reference'
);

-- Reversal after transfer ----------------------------------------------------

select is (
  (select row (reversed_credits, created)::text
    from public.reverse_payout ('tr_PayoutA1', 100000, 'transfer reversed in Stripe')),
  row (100000, true)::text,
  'a reversed transfer writes a reversal row against its payout'
);

select is (
  (select row (reversed_credits, created)::text
    from public.reverse_payout ('tr_PayoutA1', 100000, 'transfer reversed in Stripe')),
  row (100000, false)::text,
  'the same event again writes nothing'
);

select is (
  pg_temp.transferable ((select owner_a from let_fixtures), now ()),
  130000::bigint,
  'the reversed amount is transferable again'
);

select is (
  (select count (*) from public.reverse_payout ('tr_NotAPayout', 100, 'transfer reversed in Stripe')),
  0::bigint,
  'a transfer that is not a Varis payout changes nothing'
);

-- B's second payout settles, then Stripe pulls the whole transfer back.
select public.settle_payout (
  (select payout_id from public.held_payouts ()
    where owner_id = (select owner_b from let_fixtures)),
  'tr_PayoutB2'
);

select is (
  (select row (reversed_credits, created)::text
    from public.reverse_payout ('tr_PayoutB2', 217500, 'transfer reversed in Stripe')),
  row (217500, true)::text,
  'a reversal of the whole transfer is recorded in transfer terms'
);

select is (
  (select row (r.credits, r.gross_credits, r.fee_credits)::text
    from public.transactions as r
    join public.transactions as p on p.id = r.parent_transaction_id
    where p.external_reference = 'tr_PayoutB2'),
  row (250000, -250000, -32500)::text,
  'and mirrors the payout: the gross back to earnings, the fee returned'
);

select is (
  (select row (reversed_credits, created)::text
    from public.reverse_payout ('tr_PayoutB2', 217500, 'transfer reversed in Stripe')),
  row (217500, false)::text,
  'the same full reversal again writes nothing and reads the same'
);

select is (
  (select row (r.gross_credits, r.fee_credits)::text
    from public.transactions as r
    join public.transactions as p on p.id = r.parent_transaction_id
    where p.external_reference = 'tr_PayoutA1'),
  row (null::integer, null::integer)::text,
  'a partial reversal carries no fee: Varis keeps the payout fee'
);

select throws_ok (
  format ($$ select private.insert_reversal (%L, 'partial', 'test', 10) $$,
    (select id from public.transactions
      where owner_id = (select owner_a from let_fixtures)
        and transaction_type = 'earning'
        and status = 'settled'
        and not exists (select 1 from public.transactions as r
          where r.parent_transaction_id = transactions.id)
      limit 1)),
  '22023'::text,
  null::text,
  'an earning never reverses in part'
);

-- Country --------------------------------------------------------------------
-- How it is recorded is in payout_account_test.sql.

select is (
  (select payout_country from public.transferable_earnings ((select cutoff from let_fixtures))
    where owner_id = (select owner_c from let_fixtures)),
  null::text,
  'an owner whose country is unread reads as null'
);

select * from finish ();

rollback;
