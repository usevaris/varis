-- supabase/tests/buyer_fee_test.sql
--
-- The buyer fee: a call costs its price plus 5%, the hold takes exactly that,
-- the provider earns the whole price, and every amount agrees with what
-- discovery showed. A 10-cent service is 1,000 credits and charges 1,050.
--
-- throws_ok uses the four-argument form with ::text casts, as in
-- invocation_test.sql.

begin;

select plan (22);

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

select is (private.fee_credits (1000), 50, '5% of 10 cents is 50 credits');

select is (private.fee_credits (0), 0, 'a free price has no fee');

select is (
  private.fee_credits (150),
  7,
  'a fractional credit rounds down: 5% of 150 credits is 7'
);

-- What the agent sees --------------------------------------------------------

select is (
  (select price_credits from public.search_services ()
    where id = 'var_serv_feetestpaid001'),
  1050,
  'discovery shows the price with the fee'
);

select is (
  (select row (count (*), max (price_credits))::text from public.search_services (
    arg_service_id => 'var_serv_feetestpaid001')),
  row (1::bigint, 1050)::text,
  'one service by id reads the same charge'
);

select is (
  (select count (*) from public.search_services (null, null, 1049)
    where id = 'var_serv_feetestpaid001'),
  0::bigint,
  'a maximum below the charge excludes the service'
);

select is (
  (select count (*) from public.search_services (null, null, 1050)
    where id = 'var_serv_feetestpaid001'),
  1::bigint,
  'a maximum at the charge includes it'
);

select is (
  (select row (allowed, reason, price_credits)::text
    from public.check_invocation_allowed ('var_agnt_feetestagent01', 'var_serv_feetestpaid001')),
  row (true, null::text, 1050)::text,
  'the pre-check quotes the same charge'
);

-- A paid call ----------------------------------------------------------------

create temporary table let_before as
select pg_temp.available (consumer) as credits from let_fixtures;

create temporary table let_paid as
select id from public.begin_invocation (
  'var_agnt_feetestagent01', 'var_serv_feetestpaid001', 'idem-fee-paid', 'req-fee-paid'
);

select public.hold_invocation_credits ((select id from let_paid));

select is (
  (select row (c.credits, c.gross_credits, c.fee_credits, c.status)::text
    from pg_temp.charge_row ((select id from let_paid)) as c),
  row (-1050, 1050, 50, 'hold'::text)::text,
  'a 10-cent call holds 1,050 credits, the fee recorded on the hold'
);

select is (
  (select gross_credits from pg_temp.charge_row ((select id from let_paid))),
  (select price_credits from public.search_services ()
    where id = 'var_serv_feetestpaid001'),
  'the hold takes exactly what discovery showed'
);

select is (
  pg_temp.available ((select consumer from let_fixtures)),
  (select credits - 1050 from let_before),
  'the available balance drops by the whole charge'
);

select public.settle_invocation ((select id from let_paid));

select is (
  (select row (c.status, c.gross_credits, c.fee_credits, c.gross_credits - c.fee_credits)::text
    from pg_temp.charge_row ((select id from let_paid)) as c),
  row ('settled'::text, 1050, 50, 1000)::text,
  'it settles one charge: gross 1,050, fee 50, net 1,000'
);

select is (
  (select row (owner_id, credits, gross_credits, fee_credits)::text
    from public.transactions
    where invocation_id = (select id from let_paid) and transaction_type = 'earning'),
  row ((select provider from let_fixtures), 1000, 1000, 0)::text,
  'the provider earns the whole price and pays no fee'
);

-- Spend limits ---------------------------------------------------------------

select is (
  (select row (allowed, reason)::text
    from public.check_invocation_allowed ('var_agnt_feetestlimit01', 'var_serv_feetestpaid001')),
  row (false, 'per_call_limit_exceeded'::text)::text,
  'a per-call limit of exactly the price, without the fee, rejects the call'
);

create temporary table let_limited as
select id from public.begin_invocation (
  'var_agnt_feetestlimit01', 'var_serv_feetestpaid001', 'idem-fee-limit', 'req-fee-limit'
);

select throws_ok (
  format ('select public.hold_invocation_credits (%L)', (select id from let_limited)),
  '22023'::text,
  'per_call_limit_exceeded'::text,
  'and the hold rejects it under lock'
);

-- A failed call --------------------------------------------------------------

create temporary table let_failed as
select id from public.begin_invocation (
  'var_agnt_feetestagent01', 'var_serv_feetestpaid001', 'idem-fee-failed', 'req-fee-failed'
);

create temporary table let_before_failed as
select pg_temp.available (consumer) as credits from let_fixtures;

select public.hold_invocation_credits ((select id from let_failed));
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
  row (1050, -1050, -50)::text,
  'a reversal returns the whole charge and the fee with it'
);

select is (
  (select row (r.credits, r.gross_credits, r.fee_credits)::text
    from public.transactions as r
    join public.transactions as p on p.id = r.parent_transaction_id
    where p.invocation_id = (select id from let_paid) and p.transaction_type = 'earning'),
  row (-1000, -1000, 0)::text,
  'and takes back the provider''s earning'
);

select is (
  (select count (*) from public.transactions
    where invocation_id = (select id from let_paid) and transaction_type = 'reversal'),
  2::bigint,
  'one reversal per parent'
);

-- A free call ----------------------------------------------------------------

create temporary table let_free as
select id from public.begin_invocation (
  'var_agnt_feetestagent01', 'var_serv_feetestfree001', 'idem-fee-free', 'req-fee-free'
);

select is (
  public.hold_invocation_credits ((select id from let_free)),
  null::text,
  'a free call holds nothing'
);

select is (
  (select count (*) from public.transactions where invocation_id = (select id from let_free)),
  0::bigint,
  'and writes no transaction row'
);

select * from finish ();

rollback;
