-- supabase/tests/fee_test.sql
--
-- The two fees: a call costs its price plus the 2.5% buyer fee, the hold
-- takes exactly that, the provider earns the price less the 10% provider fee,
-- and every amount agrees with what discovery showed. A 10-cent service is
-- 1,000 credits, charges 1,025, and earns the provider 900.
--
-- throws_ok uses the four-argument form with ::text casts, as in
-- invocation_test.sql.

begin;

select plan (28);

-- Fixtures -------------------------------------------------------------------
--
-- A consumer, funded by a $5 top-up and the grant it earns, with two agents: one
-- unlimited, one whose per-call limit is exactly the price without the fee.
-- A provider with a 10-cent service and a free one.

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-000000000001', 'fee-consumer@test.usevaris.com'),
  ('00000000-0000-0000-0000-000000000002', 'fee-provider@test.usevaris.com');

create temporary table let_fixtures as
select
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-000000000001') as consumer,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-000000000002') as provider;

select * from public.credit_topup ((select consumer from let_fixtures), 50000, 'pi_test_buyer_fee');

insert into public.agents (id, owner_id, name, per_call_credit_limit)
select 'var_agnt_feetestagent01', consumer, 'Fee agent', null from let_fixtures
union all
select 'var_agnt_feetestlimit01', consumer, 'Limited agent', 1000 from let_fixtures;

insert into public.services (
  id, owner_id, created_by_user_id, name, slug, status, service_type,
  price_credits, endpoint_url, input_schema, output_schema
)
select
  'var_serv_feetestpaid001', provider, '00000000-0000-0000-0000-000000000002'::uuid,
  'Fee service', 'fee-service', 'published', 'tool', 1000,
  'https://example.test/invoke', '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb
from let_fixtures
union all
select
  'var_serv_feetestfree001', provider, '00000000-0000-0000-0000-000000000002'::uuid,
  'Free service', 'free-service', 'published', 'tool', 0,
  'https://example.test/invoke', '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb
from let_fixtures;

create function pg_temp.available (arg_owner_id text)
returns bigint
language sql
as $$
  select available_credits from public.balances where owner_id = arg_owner_id;
$$;

create function pg_temp.charge_row (arg_invocation_id text)
returns public.transactions
language sql
as $$
  select * from public.transactions
  where invocation_id = arg_invocation_id and transaction_type = 'invocation';
$$;

-- The fee --------------------------------------------------------------------

select is (private.buyer_fee_credits (1000), 25, 'the buyer fee is 2.5%: 25 credits on 10 cents');

select is (private.buyer_fee_credits (0), 0, 'a free price has no buyer fee');

select is (
  private.buyer_fee_credits (100),
  2,
  'a fractional credit rounds down: 2.5% of 1 cent (100 credits) is 2'
);

select is (private.provider_fee_credits (1000), 100, 'the provider fee is 10%: 100 credits on 10 cents');

select is (private.provider_fee_credits (0), 0, 'a free price has no provider fee');

select is (
  row (100000 + private.buyer_fee_credits (100000),
       100000 - private.provider_fee_credits (100000))::text,
  row (102500, 90000)::text,
  'a $10 price: the buyer pays $10.25 and the provider keeps $9'
);

select is (
  private.buyer_fee_credits (2000000000),
  50000000,
  'no overflow on a price near the integer ceiling'
);

-- What the agent sees --------------------------------------------------------

select is (
  (select price_credits from public.search_services ()
    where id = 'var_serv_feetestpaid001'),
  1025,
  'discovery shows the price with the buyer fee'
);

select is (
  (select row (count (*), max (price_credits))::text from public.search_services (
    arg_service_id => 'var_serv_feetestpaid001')),
  row (1::bigint, 1025)::text,
  'one service by id reads the same charge'
);

select is (
  (select count (*) from public.search_services (null, null, 1024)
    where id = 'var_serv_feetestpaid001'),
  0::bigint,
  'a maximum below the charge excludes the service'
);

select is (
  (select count (*) from public.search_services (null, null, 1025)
    where id = 'var_serv_feetestpaid001'),
  1::bigint,
  'a maximum at the charge includes it'
);

select is (
  (select row (allowed, reason, price_credits)::text
    from public.check_invocation_allowed ('var_agnt_feetestagent01', 'var_serv_feetestpaid001')),
  row (true, null::text, 1025)::text,
  'the pre-check quotes the same charge'
);

-- A paid call ----------------------------------------------------------------

create temporary table let_before as
select pg_temp.available (consumer) as credits from let_fixtures;

create temporary table let_paid as
select id from public.begin_invocation (
  'var_agnt_feetestagent01', 'var_serv_feetestpaid001', 'idem-fee-paid', 'req-fee-paid', null
);

select is (
  (select row (c.credits, c.gross_credits, c.fee_credits, c.status)::text
    from pg_temp.charge_row ((select id from let_paid)) as c),
  row (-1025, 1025, 25, 'hold'::text)::text,
  'a 10-cent call holds 1,025 credits, the buyer fee recorded on the hold'
);

select is (
  (select gross_credits from pg_temp.charge_row ((select id from let_paid))),
  (select price_credits from public.search_services ()
    where id = 'var_serv_feetestpaid001'),
  'the hold takes exactly what discovery showed'
);

select is (
  pg_temp.available ((select consumer from let_fixtures)),
  (select credits - 1025 from let_before),
  'the available balance drops by the whole charge'
);

select public.settle_invocation ((select id from let_paid));

select is (
  (select row (c.status, c.gross_credits, c.fee_credits, c.gross_credits - c.fee_credits)::text
    from pg_temp.charge_row ((select id from let_paid)) as c),
  row ('settled'::text, 1025, 25, 1000)::text,
  'it settles one charge: gross 1,025, buyer fee 25, net 1,000'
);

select is (
  (select row (owner_id, credits, gross_credits, fee_credits)::text
    from public.transactions
    where invocation_id = (select id from let_paid) and transaction_type = 'earning'),
  row ((select provider from let_fixtures), 900, 1000, 100)::text,
  'the provider earns the price less the 10% provider fee: 900 of 1,000'
);

-- Spend limits ---------------------------------------------------------------

select is (
  (select row (allowed, reason)::text
    from public.check_invocation_allowed ('var_agnt_feetestlimit01', 'var_serv_feetestpaid001')),
  row (false, 'per_call_limit_exceeded'::text)::text,
  'a per-call limit of exactly the price, without the fee, rejects the call'
);

select throws_ok (
  $test$ select public.begin_invocation ('var_agnt_feetestlimit01', 'var_serv_feetestpaid001', 'idem-fee-limit', 'req-fee-limit', null) $test$,
  '22023'::text,
  'per_call_limit_exceeded'::text,
  'and the hold inside begin_invocation rejects it under lock'
);

-- A failed call --------------------------------------------------------------

create temporary table let_before_failed as
select pg_temp.available (consumer) as credits from let_fixtures;

create temporary table let_failed as
select id from public.begin_invocation (
  'var_agnt_feetestagent01', 'var_serv_feetestpaid001', 'idem-fee-failed', 'req-fee-failed', null
);

select public.fail_invocation_credits ((select id from let_failed));

select is (
  pg_temp.available ((select consumer from let_fixtures)),
  (select credits from let_before_failed),
  'a failed call returns the whole charge, fee included'
);

select is (
  (select count (*) from public.transactions
    where invocation_id = (select id from let_failed) and transaction_type = 'reversal'),
  0::bigint,
  'by failing the hold, with no reversal row'
);

-- Reversing a settled call ---------------------------------------------------

select public.reverse_invocation ((select id from let_paid), 'test reversal');

select is (
  (select row (r.credits, r.gross_credits, r.fee_credits)::text
    from public.transactions as r
    where r.parent_transaction_id = (select (pg_temp.charge_row ((select id from let_paid))).id)),
  row (1025, -1025, -25)::text,
  'a reversal returns the whole charge and the buyer fee with it'
);

select is (
  (select row (r.credits, r.gross_credits, r.fee_credits)::text
    from public.transactions as r
    join public.transactions as p on p.id = r.parent_transaction_id
    where p.invocation_id = (select id from let_paid) and p.transaction_type = 'earning'),
  row (-900, -1000, -100)::text,
  'and takes back the provider''s earning, returning the provider fee too'
);

select is (
  (select count (*) from public.transactions
    where invocation_id = (select id from let_paid) and transaction_type = 'reversal'),
  2::bigint,
  'one reversal per parent'
);

-- Reversing by the charge: reverse_charge takes the charge's ID and finds
-- its earning, for calls as for skills.
create temporary table let_paid_again as
select id from public.begin_invocation (
  'var_agnt_feetestagent01', 'var_serv_feetestpaid001', 'idem-fee-paid-again', 'req-fee-paid-again', null
);

select is (
  (select acting_agent_id from pg_temp.charge_row ((select id from let_paid_again))),
  'var_agnt_feetestagent01',
  'a call''s hold names the agent that spent it'
);

select public.settle_invocation ((select id from let_paid_again));

select is (
  (select count (*) from public.reverse_charge (
    (select (pg_temp.charge_row ((select id from let_paid_again))).id), 'test reversal by charge')),
  2::bigint,
  'reverse_charge reverses a call''s charge and its earning together'
);

-- A free call ----------------------------------------------------------------

create temporary table let_free as
select id, status from public.begin_invocation (
  'var_agnt_feetestagent01', 'var_serv_feetestfree001', 'idem-fee-free', 'req-fee-free', null
);

select is (
  (select status from let_free),
  'processing',
  'a free call begins without a hold'
);

select is (
  (select count (*) from public.transactions where invocation_id = (select id from let_free)),
  0::bigint,
  'and writes no transaction row'
);

select * from finish ();

rollback;
