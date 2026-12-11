-- supabase/tests/platform_position_test.sql
--
-- platform_position says what Varis may withdraw: settled fees not yet taken,
-- never more than equity. The database may already hold other owners'
-- money, so every check is a change from a snapshot, not an absolute total.
-- Every figure is in credits, exact: $1 is 10,000.

begin;

select plan (14);

select ok (
  not has_function_privilege ('authenticated', 'public.platform_position(bigint)', 'execute')
  and not has_function_privilege ('authenticated', 'public.record_platform_payout(text, text, bigint, timestamptz)', 'execute'),
  'signed-in users cannot read or write the platform position'
);

-- A Stripe balance large enough that equity never limits withdrawable, so
-- the fee arithmetic shows on its own.
create temporary table let_plenty as select 100000000000::bigint as credits;

create temporary table let_start as
select * from public.platform_position ((select credits from let_plenty));

-- Fixtures: two signups, which bring no credits, a consumer agent, and a
-- provider's $1 service.

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-000000000001', 'consumer@test.usevaris.com'),
  ('00000000-0000-0000-0000-000000000002', 'provider@test.usevaris.com');

create temporary table let_fixtures as
select
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-000000000001') as consumer,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-000000000002') as provider;

select is (
  (select customer_credits from public.platform_position (0))
    - (select customer_credits from let_start),
  0::bigint,
  'signups owe customers nothing'
);

-- A $10 top-up arrives, and the consumer redeems a $2 grant coupon, written
-- directly as public.redeem_grant_coupon writes it.
select * from public.credit_topup ((select consumer from let_fixtures), 100000, 'pi_test_position');

insert into public.transactions (owner_id, transaction_type, credits, status, completed_at, grant_reason)
select consumer, 'grant', 20000, 'settled', now(), 'coupon' from let_fixtures;

select is (
  (select customer_credits from public.platform_position (0))
    - (select customer_credits from let_start),
  120000::bigint,
  'a $10 top-up owes customers $10, and a $2 coupon $2 more'
);

-- Stripe now holds the $10 too, so only the coupon is unbacked.
select is (
  (select equity_credits
    from public.platform_position ((select credits + 100000 from let_plenty)))
    - (select equity_credits from let_start),
  -20000::bigint,
  'the grant lowers equity: credits nobody paid for'
);

create temporary table let_topped_up as
select * from public.platform_position ((select credits from let_plenty));

select is (
  (select fees_earned_credits from let_topped_up) - (select fees_earned_credits from let_start),
  0::bigint,
  'a top-up alone earns no fee'
);

-- The consumer calls the provider's $1 service, paying $1.025 with the buyer
-- fee; the provider keeps 90 cents after the provider fee.
insert into public.agents (id, owner_id, name)
select 'var_agnt_positiontest01', consumer, 'Position agent' from let_fixtures;

insert into public.services (
  id, owner_id, created_by_user_id, name, slug, status, service_type,
  price_credits, endpoint_url, input_schema, output_schema
)
select
  'var_serv_positiontest01', provider, '00000000-0000-0000-0000-000000000002',
  'Position service', 'position-service', 'published', 'tool', 10000,
  'https://example.test/invoke', '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb
from let_fixtures;

create temporary table let_call as
select id from public.begin_invocation (
  'var_agnt_positiontest01', 'var_serv_positiontest01', 'idem-position', 'req-position', null
);
select public.settle_invocation ((select id from let_call));

create temporary table let_spent as
select * from public.platform_position ((select credits from let_plenty));

select is (
  (select fees_earned_credits from let_spent) - (select fees_earned_credits from let_topped_up),
  1250::bigint,
  'a $1 call earns both fees: 250 from the buyer, 1,000 from the provider'
);

select is (
  (select provider_earnings_credits from let_spent) - (select provider_earnings_credits from let_topped_up),
  9000::bigint,
  'and owes the provider the price less the provider fee'
);

select is (
  (select withdrawable_credits from let_spent) - (select withdrawable_credits from let_topped_up),
  1250::bigint,
  'both fees become withdrawable'
);

-- Varis withdraws 5 cents, 500 credits.
select is (
  public.record_platform_payout ('po_TestPosition01', 'paid', 500, now()),
  true,
  'a payout is recorded'
);

select is (
  public.record_platform_payout ('po_TestPosition01', 'paid', 500, now()),
  false,
  'the same payout again records nothing'
);

select is (
  (select withdrawable_credits from public.platform_position ((select credits from let_plenty)))
    - (select withdrawable_credits from let_spent),
  -500::bigint,
  'a withdrawal lowers withdrawable, once'
);

-- The bank sends it back.
select public.record_platform_payout ('po_TestPosition01', 'failed', 500, now());

select is (
  (select withdrawable_credits from public.platform_position ((select credits from let_plenty))),
  (select withdrawable_credits from let_spent),
  'a failed payout counts as never withdrawn'
);

select is (
  (select withdrawable_credits from public.platform_position (0)),
  0::bigint,
  'with less in Stripe than is owed, nothing is withdrawable'
);

-- The call is reversed after review: both fees go back with the charge and
-- the earning.
select public.reverse_invocation ((select id from let_call), 'test reversal');

select is (
  (select fees_earned_credits from public.platform_position ((select credits from let_plenty)))
    - (select fees_earned_credits from let_topped_up),
  0::bigint,
  'a reversed call earns no fee'
);

select * from finish ();

rollback;
