-- supabase/tests/platform_admin_test.sql
--
-- The admin portal's functions answer only platform admins, and the three
-- proof points count what they claim to. The database may already hold other
-- owners' rows, so every proof-point check is a change from a snapshot, not
-- an absolute total.
--
-- throws_ok uses the four-argument form with ::text casts, as in
-- credit_topup_test.sql.

begin;

select plan (42);

-- Privileges -----------------------------------------------------------------

create temporary table let_admin_functions as
select f::regprocedure as fn
from unnest (array[
  'public.is_platform_admin(uuid)',
  'public.admin_overview(uuid)',
  'public.admin_signups_by_week(uuid, integer)',
  'public.admin_recent_signups(uuid, integer)',
  'public.admin_invocations_by_day(uuid, integer)',
  'public.admin_top_services(uuid, integer, integer)',
  'public.admin_platform_position(uuid, bigint)'
]) as f;

select is (
  (select coalesce (array_agg (fn::text order by 1), '{}')
   from let_admin_functions
   where has_function_privilege ('anon', fn::oid, 'execute')),
  '{}'::text[],
  'anon can call no admin function'
);

select is (
  (select coalesce (array_agg (fn::text order by 1), '{}')
   from let_admin_functions
   where has_function_privilege ('authenticated', fn::oid, 'execute')),
  '{}'::text[],
  'signed-in users can call no admin function'
);

-- Fixtures: an admin, a consumer who never publishes, a provider, and a
-- consumer who has also published. Signup brings no credits, so each owner is
-- given its $2 first-action grant below, enough for one $1.05 call.

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-00000000ad01', 'admin@test.usevaris.com'),
  ('00000000-0000-0000-0000-00000000ad02', 'outsider@test.usevaris.com'),
  ('00000000-0000-0000-0000-00000000ad03', 'indie@test.usevaris.com'),
  ('00000000-0000-0000-0000-00000000ad04', 'publisher@test.usevaris.com');

create temporary table let_fixtures as
select
  '00000000-0000-0000-0000-00000000ad01'::uuid as admin_user,
  '00000000-0000-0000-0000-00000000ad02'::uuid as outsider_user,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-00000000ad01') as admin_owner,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-00000000ad02') as outsider_owner,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-00000000ad03') as indie_owner,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-00000000ad04') as publisher_owner;

-- $2 of credit each, as the first-action grants from before wrote it.
insert into public.transactions (owner_id, transaction_type, credits, status, completed_at, grant_reason)
select o, 'grant', 20000, 'settled', now(), 'first_invocation'
from let_fixtures,
  unnest (array[admin_owner, outsider_owner, indie_owner, publisher_owner]) as o;

-- Who is an admin ------------------------------------------------------------

select is (
  public.is_platform_admin (null),
  false,
  'no user is not an admin'
);

select is (
  public.is_platform_admin ((select admin_user from let_fixtures)),
  false,
  'a user is not an admin until added'
);

insert into private.platform_admins (user_id)
select admin_user from let_fixtures;

select is (
  public.is_platform_admin ((select admin_user from let_fixtures)),
  true,
  'an added user is an admin'
);

select is (
  public.is_platform_admin ((select outsider_user from let_fixtures)),
  false,
  'another user still is not'
);

-- Refusals: a non-admin and no user at all -----------------------------------

create temporary table let_admin_calls as
select *
from (values
  ('admin_overview', 'select * from public.admin_overview (%s)'),
  ('admin_signups_by_week', 'select * from public.admin_signups_by_week (%s, 12)'),
  ('admin_recent_signups', 'select * from public.admin_recent_signups (%s, 50)'),
  ('admin_invocations_by_day', 'select * from public.admin_invocations_by_day (%s, 30)'),
  ('admin_top_services', 'select * from public.admin_top_services (%s, 30, 20)'),
  ('admin_platform_position', 'select * from public.admin_platform_position (%s, 0)')
) as c (fn, call);

select throws_ok (
  format (c.call, quote_literal ((select outsider_user from let_fixtures))),
  '42501'::text,
  null::text,
  c.fn || ' refuses a user who is not an admin'
)
from let_admin_calls as c;

select throws_ok (
  format (c.call, 'null'),
  '42501'::text,
  null::text,
  c.fn || ' refuses a null user'
)
from let_admin_calls as c;


-- The snapshot ---------------------------------------------------------------

create temporary table let_start as
select * from public.admin_overview ('00000000-0000-0000-0000-00000000ad01');

-- How far one admin_overview column has moved since the snapshot.
create function pg_temp.overview_change (arg_column text)
returns bigint
language plpgsql
as $$
declare
  let_now bigint;
  let_start bigint;
begin
  execute format (
    'select %I from public.admin_overview (%L)',
    arg_column, '00000000-0000-0000-0000-00000000ad01'
  ) into let_now;
  execute format ('select %I from let_start', arg_column) into let_start;
  return let_now - let_start;
end;
$$;

-- One paid call that succeeds and settles, as the gateway makes it.
create function pg_temp.paid_call (arg_agent_id text, arg_service_id text, arg_key text)
returns text
language plpgsql
as $$
declare
  let_invocation_id text;
begin
  select i.id into let_invocation_id
  from public.begin_invocation (arg_agent_id, arg_service_id, arg_key, 'req-' || arg_key, null) as i;
  perform public.complete_invocation (let_invocation_id, 'success');
  perform public.settle_invocation (let_invocation_id);
  return let_invocation_id;
end;
$$;

-- Proof point 3: self-serve publishes ----------------------------------------

insert into public.services (
  id, owner_id, created_by_user_id, name, slug, status, service_type,
  price_credits, endpoint_url, input_schema, output_schema, published_at
)
select
  'var_serv_admintestindie', indie_owner, '00000000-0000-0000-0000-00000000ad03',
  'Indie service', 'admin-test-indie', 'published', 'tool', 10000,
  'https://example.test/indie', '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb, now()
from let_fixtures;

select is (
  pg_temp.overview_change ('self_serve_publishes'),
  1::bigint,
  'a service published by someone who is not an admin counts'
);

insert into public.services (
  id, owner_id, created_by_user_id, name, slug, status, service_type,
  price_credits, endpoint_url, input_schema, output_schema
)
select
  'var_serv_admintestdraft', indie_owner, '00000000-0000-0000-0000-00000000ad03',
  'Indie draft', 'admin-test-draft', 'draft', 'tool', 10000,
  'https://example.test/draft', '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb
from let_fixtures;

select is (
  pg_temp.overview_change ('self_serve_publishes'),
  1::bigint,
  'a draft that was never published does not'
);

-- The admin's service and one from a consumer who also publishes.
insert into public.services (
  id, owner_id, created_by_user_id, name, slug, status, service_type,
  price_credits, endpoint_url, input_schema, output_schema, published_at
)
select
  'var_serv_admintestadmin', admin_owner, '00000000-0000-0000-0000-00000000ad01'::uuid,
  'Admin service', 'admin-test-admin', 'published', 'tool', 10000,
  'https://example.test/admin', '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb, now()
from let_fixtures
union all
select
  'var_serv_admintestpubl', publisher_owner, '00000000-0000-0000-0000-00000000ad04'::uuid,
  'Publisher service', 'admin-test-publisher', 'published', 'tool', 10000,
  'https://example.test/publisher', '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb, now()
from let_fixtures;

insert into public.agents (id, owner_id, name)
select 'var_agnt_admintestagt01', admin_owner, 'Admin agent' from let_fixtures
union all
select 'var_agnt_admintestagt02', outsider_owner, 'Outsider agent' from let_fixtures
union all
select 'var_agnt_admintestagt03', indie_owner, 'Indie agent' from let_fixtures
union all
select 'var_agnt_admintestagt04', publisher_owner, 'Publisher agent' from let_fixtures;

-- Proof points 1 and 2: outside spend and independent services ---------------

-- The indie provider calls their own service.
select pg_temp.paid_call ('var_agnt_admintestagt03', 'var_serv_admintestindie', 'admin-test-self');

select is (
  pg_temp.overview_change ('independent_services'),
  0::bigint,
  'a service called only by its own owner is not independent'
);

-- The outsider, who never published, spends $1 on the admin's service.
create temporary table let_outsider_call as
select pg_temp.paid_call ('var_agnt_admintestagt02', 'var_serv_admintestadmin', 'admin-test-outsider') as id;

select is (
  pg_temp.overview_change ('outside_spend_credits'),
  10250::bigint,
  'spend by someone who never published counts at what they paid, buyer fee included'
);

select is (
  pg_temp.overview_change ('outside_spenders'),
  1::bigint,
  'and counts them as one outside spender'
);

select is (
  pg_temp.overview_change ('outside_paid_spend_credits'),
  0::bigint,
  'spend the grant covers is not paid spend'
);

select is (
  pg_temp.overview_change ('independent_services'),
  0::bigint,
  'a call to an admin''s service makes no service independent'
);

select * from public.reverse_invocation (
  (select id from let_outsider_call), 'admin portal test', 'test'
);

select is (
  pg_temp.overview_change ('outside_spend_credits'),
  0::bigint,
  'a reversed call no longer counts as outside spend'
);

-- The admin calls the indie provider's service.
select pg_temp.paid_call ('var_agnt_admintestagt01', 'var_serv_admintestindie', 'admin-test-admin');

select is (
  pg_temp.overview_change ('outside_spend_credits'),
  0::bigint,
  'spend by an admin owner does not count'
);

select is (
  pg_temp.overview_change ('independent_services'),
  1::bigint,
  'a non-admin''s service called by another owner is independent'
);

-- A consumer who has published calls the admin's service.
select pg_temp.paid_call ('var_agnt_admintestagt04', 'var_serv_admintestadmin', 'admin-test-publisher');

select is (
  pg_temp.overview_change ('outside_spend_credits'),
  0::bigint,
  'spend by an owner who has published does not count'
);

-- Top-ups by others ----------------------------------------------------------

select * from public.credit_topup (
  (select outsider_owner from let_fixtures), 100000, 'pi_test_admin_outsider'
);

select is (
  pg_temp.overview_change ('topups_by_others'),
  1::bigint,
  'a top-up by someone who is not an admin counts'
);

select * from public.credit_topup (
  (select admin_owner from let_fixtures), 100000, 'pi_test_admin_self'
);

select is (
  pg_temp.overview_change ('topups_by_others_credits'),
  100000::bigint,
  'an admin''s own top-up does not'
);

select is (
  pg_temp.overview_change ('topups_total_credits'),
  200000::bigint,
  'the total counts every top-up, the admin''s included'
);

-- Top services ---------------------------------------------------------------

select is (
  (select (t.calls, t.distinct_consumers, t.spend_credits, t.is_admin_owned)::text
   from public.admin_top_services ('00000000-0000-0000-0000-00000000ad01', 30, 100) as t
   where t.service_id = 'var_serv_admintestindie'),
  '(2,1,20500,f)',
  'top services counts calls, other owners as consumers, and settled spend'
);

select is (
  (select (t.calls, t.distinct_consumers, t.spend_credits, t.is_admin_owned)::text
   from public.admin_top_services ('00000000-0000-0000-0000-00000000ad01', 30, 100) as t
   where t.service_id = 'var_serv_admintestadmin'),
  '(2,2,10250,t)',
  'an admin''s service is marked, and a reversed call adds no spend'
);

-- Recent sign-ups ------------------------------------------------------------

select is (
  (select (r.owner_id = f.outsider_owner, r.active_agents, r.published_services,
           r.spent_credits, r.topped_up_credits)::text
   from public.admin_recent_signups ('00000000-0000-0000-0000-00000000ad01', 200) as r
   cross join let_fixtures as f
   where r.user_id = f.outsider_user),
  '(t,1,0,0,100000)',
  'a recent sign-up shows their owner, agents, publishes, spend, and top-ups'
);

-- Buckets --------------------------------------------------------------------

select is (
  (select count(*) from public.admin_signups_by_week ('00000000-0000-0000-0000-00000000ad01', 0)),
  1::bigint,
  'weeks clamp up to one'
);

select is (
  (select count(*) from public.admin_signups_by_week ('00000000-0000-0000-0000-00000000ad01', 500)),
  104::bigint,
  'weeks clamp down to 104'
);

select is (
  (select count(*) from public.admin_invocations_by_day ('00000000-0000-0000-0000-00000000ad01', 7)),
  7::bigint,
  'seven days return seven rows, empty days included'
);

select is (
  (select (max(d.day), min(d.day))::text
   from public.admin_invocations_by_day ('00000000-0000-0000-0000-00000000ad01', 7) as d),
  (select ((now() at time zone 'utc')::date, (now() at time zone 'utc')::date - 6)::text),
  'the days run from today, UTC, back six'
);

select is (
  (select count(*)
   from public.admin_invocations_by_day ('00000000-0000-0000-0000-00000000ad01', 7) as d
   where d.total is null
     or d.total <> d.success + d.failed + d.processing),
  0::bigint,
  'every day has counts, zero when nothing happened'
);

-- Platform position ----------------------------------------------------------

select is (
  (select p::text from public.admin_platform_position ('00000000-0000-0000-0000-00000000ad01', 123456) as p),
  (select p::text from public.platform_position (123456) as p),
  'the admin position is platform_position for the same balance'
);

-- Paid spend --------------------------------------------------------------
--
-- The outsider has since topped up. Two more calls spend 20,500 credits
-- against a 20,000-credit grant, so 500 of it is their own money.

select pg_temp.paid_call ('var_agnt_admintestagt02', 'var_serv_admintestadmin', 'admin-test-paid-1');
select pg_temp.paid_call ('var_agnt_admintestagt02', 'var_serv_admintestadmin', 'admin-test-paid-2');

select is (
  pg_temp.overview_change ('outside_paid_spend_credits'),
  500::bigint,
  'paid spend is spend beyond the owner''s grant'
);

select * from finish ();

rollback;
