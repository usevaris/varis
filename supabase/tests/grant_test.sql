-- supabase/tests/grant_test.sql
--
-- The first-action grant: $2, 20,000 credits, once per owner, for the first
-- of publishing a service, topping up, or a first paid call the balance
-- can't cover. Signup grants nothing; identity_test.sql checks that.
--
-- throws_ok uses the four-argument form with ::text casts, as in
-- invocation_test.sql.

begin;

select plan (20);

-- Reachability ---------------------------------------------------------------

select ok (
  not has_function_privilege ('authenticated', 'public.grant_first_invocation_credits(text, integer)', 'execute')
  and not has_function_privilege ('anon', 'public.grant_first_invocation_credits(text, integer)', 'execute'),
  'signed-in and anonymous callers cannot grant themselves credits'
);

select ok (
  has_function_privilege ('service_role', 'public.grant_first_invocation_credits(text, integer)', 'execute'),
  'service_role can, for the gateway'
);

-- Fixtures -------------------------------------------------------------------
--
-- Four owners, one per path: a publisher, a drafter who publishes later by
-- PATCH, a buyer who tops up, and a buyer whose first paid call earns it.

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-0000000000a1', 'grant-publisher@test.usevaris.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'grant-drafter@test.usevaris.com'),
  ('00000000-0000-0000-0000-0000000000a3', 'grant-topper@test.usevaris.com'),
  ('00000000-0000-0000-0000-0000000000a4', 'grant-caller@test.usevaris.com');

create temporary table let_fixtures as
select
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-0000000000a1') as publisher,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-0000000000a2') as drafter,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-0000000000a3') as topper,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-0000000000a4') as caller,
  (select slug from public.categories where 'service' = any (domains) order by slug limit 1) as category;

create function pg_temp.grants (arg_owner_id text)
returns text
language sql
as $$
  select coalesce (string_agg (t.credits || ':' || t.grant_reason, ','), 'none')
  from public.transactions as t
  where t.owner_id = arg_owner_id and t.transaction_type = 'grant';
$$;

create function pg_temp.publish (arg_owner_id text, arg_user_id uuid, arg_slug text, arg_status text)
returns text
language sql
as $$
  select p.service_id
  from public.publish_service (
    arg_owner_id, arg_user_id, arg_slug, 'Grant test', 'For the grant test', 'tool',
    array[(select category from let_fixtures)],
    '{"type":"object"}'::jsonb, '{"type":"object"}'::jsonb,
    'https://example.test/grant', 1000, '1.0.0', arg_status
  ) as p;
$$;

-- Publishing -----------------------------------------------------------------

select pg_temp.publish (
  (select publisher from let_fixtures), '00000000-0000-0000-0000-0000000000a1',
  'grant-first', 'published'
);

select is (
  pg_temp.grants ((select publisher from let_fixtures)),
  '20000:first_publish',
  'a first publish earns the $2 grant'
);

select pg_temp.publish (
  (select publisher from let_fixtures), '00000000-0000-0000-0000-0000000000a1',
  'grant-second', 'published'
);

select is (
  pg_temp.grants ((select publisher from let_fixtures)),
  '20000:first_publish',
  'a second publish earns nothing more'
);

select * from public.credit_topup ((select publisher from let_fixtures), 500000, 'pi_test_grant_publisher');

select is (
  pg_temp.grants ((select publisher from let_fixtures)),
  '20000:first_publish',
  'nor does a later top-up: an owner gets one grant'
);

create temporary table let_draft as
select pg_temp.publish (
  (select drafter from let_fixtures), '00000000-0000-0000-0000-0000000000a2',
  'grant-draft', 'draft'
) as id;

select is (
  pg_temp.grants ((select drafter from let_fixtures)),
  'none',
  'saving a draft earns nothing'
);

select * from public.update_service (
  (select drafter from let_fixtures), (select id from let_draft), arg_status => 'published'
);

select is (
  pg_temp.grants ((select drafter from let_fixtures)),
  '20000:first_publish',
  'publishing a draft by update earns the grant'
);

-- Topping up -----------------------------------------------------------------

select * from public.credit_topup ((select topper from let_fixtures), 150000, 'pi_test_grant_topper');

select is (
  pg_temp.grants ((select topper from let_fixtures)),
  '20000:first_top_up',
  'a first top-up earns the grant'
);

select is (
  (select available_credits from public.balances
    where owner_id = (select topper from let_fixtures)),
  170000::bigint,
  'on top of the credits bought'
);

select * from public.credit_topup ((select topper from let_fixtures), 150000, 'pi_test_grant_topper');
select * from public.credit_topup ((select topper from let_fixtures), 150000, 'pi_test_grant_topper_2');

select is (
  pg_temp.grants ((select topper from let_fixtures)),
  '20000:first_top_up',
  'neither a repeated nor a second top-up earns another'
);

-- A first paid call ----------------------------------------------------------

select is (
  public.grant_first_invocation_credits ((select caller from let_fixtures), 30000),
  0,
  'a first call the grant cannot cover earns nothing'
);

select is (
  pg_temp.grants ((select caller from let_fixtures)),
  'none',
  'and writes no grant, so the first top-up can earn it'
);

select is (
  public.grant_first_invocation_credits ((select caller from let_fixtures), 1050),
  20000,
  'a first call the grant covers earns it'
);

select is (
  pg_temp.grants ((select caller from let_fixtures)),
  '20000:first_invocation',
  'recorded as earned by a first paid call'
);

select is (
  public.grant_first_invocation_credits ((select caller from let_fixtures), 1050),
  0,
  'a second short call earns nothing'
);

select is (
  public.grant_first_invocation_credits ((select publisher from let_fixtures), 1050),
  0,
  'nor does a call by an owner that earned its grant another way'
);

-- The guarantees -------------------------------------------------------------

select throws_ok (
  format (
    $$ insert into public.transactions (owner_id, transaction_type, credits, status, completed_at, grant_reason)
       values (%L, 'grant', 20000, 'settled', now(), 'first_top_up') $$,
    (select caller from let_fixtures)
  ),
  '23505'::text,
  null::text,
  'the index refuses a second grant on one owner, whatever writes it'
);

select throws_ok (
  format (
    $$ update public.transactions set grant_reason = 'first_top_up'
       where owner_id = %L and transaction_type = 'grant' $$,
    (select caller from let_fixtures)
  ),
  '23514'::text,
  null::text,
  'a grant''s reason is written once'
);

select throws_ok (
  format (
    $$ insert into public.transactions (owner_id, transaction_type, credits, status, completed_at, external_reference, grant_reason)
       values (%L, 'topup', 100, 'settled', now(), 'pi_test_grant_reason', 'first_top_up') $$,
    (select topper from let_fixtures)
  ),
  '23514'::text,
  null::text,
  'only a grant carries a grant reason'
);

select throws_ok (
  format (
    $$ select private.grant_first_action_credits (%L, 'signup') $$,
    (select drafter from let_fixtures)
  ),
  '22023'::text,
  null::text,
  'a grant needs one of the three first actions'
);

select * from finish ();

rollback;
