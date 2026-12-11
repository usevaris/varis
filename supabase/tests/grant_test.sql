-- supabase/tests/grant_test.sql
--
-- No free credits. Signing up, publishing a service, publishing a draft by
-- update, and topping up each grant nothing; credits come only from a
-- top-up or a grant coupon (grant_coupon_test.sql). Signup is also checked
-- in identity_test.sql.
--
-- The first-action grants Varis gave before stay in the ledger, so the
-- guarantees on grant rows are still tested here.
--
-- throws_ok uses the four-argument form with ::text casts, as in
-- invocation_test.sql.

begin;

select plan (12);

-- The grant functions are gone -----------------------------------------------

select hasnt_function (
  'public', 'grant_first_invocation_credits', array['text', 'integer'],
  'nothing grants credits for a first paid call'
);

select hasnt_function (
  'private', 'grant_first_action_credits', array['text', 'text'],
  'nothing grants credits for a first action'
);

-- Fixtures -------------------------------------------------------------------
--
-- Three owners: a publisher, a drafter who publishes later by update, and a
-- buyer who tops up.

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-0000000000a1', 'grant-publisher@test.usevaris.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'grant-drafter@test.usevaris.com'),
  ('00000000-0000-0000-0000-0000000000a3', 'grant-topper@test.usevaris.com');

create temporary table let_fixtures as
select
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-0000000000a1') as publisher,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-0000000000a2') as drafter,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-0000000000a3') as topper,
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

-- Signing up -----------------------------------------------------------------

select is (
  pg_temp.grants ((select publisher from let_fixtures)),
  'none',
  'signing up grants nothing'
);

-- Publishing -----------------------------------------------------------------

select pg_temp.publish (
  (select publisher from let_fixtures), '00000000-0000-0000-0000-0000000000a1',
  'grant-first', 'published'
);

select is (
  pg_temp.grants ((select publisher from let_fixtures)),
  'none',
  'publishing a service grants nothing'
);

create temporary table let_draft as
select pg_temp.publish (
  (select drafter from let_fixtures), '00000000-0000-0000-0000-0000000000a2',
  'grant-draft', 'draft'
) as id;

select * from public.update_service (
  (select drafter from let_fixtures), (select id from let_draft), arg_status => 'published'
);

select is (
  pg_temp.grants ((select drafter from let_fixtures)),
  'none',
  'publishing a draft by update grants nothing'
);

-- Topping up -----------------------------------------------------------------

select * from public.credit_topup ((select topper from let_fixtures), 150000, 'pi_test_grant_topper');

select is (
  pg_temp.grants ((select topper from let_fixtures)),
  'none',
  'topping up grants nothing'
);

select is (
  (select available_credits from public.balances
    where owner_id = (select topper from let_fixtures)),
  150000::bigint,
  'the balance is exactly the credits bought'
);

select is (
  (select available_credits from public.balances
    where owner_id = (select publisher from let_fixtures)),
  0::bigint,
  'a publisher who never topped up has no credits'
);

-- The guarantees on grant rows ----------------------------------------------
--
-- A first-action grant from before, written directly as the old function did.

insert into public.transactions (owner_id, transaction_type, credits, status, completed_at, grant_reason)
values ((select drafter from let_fixtures), 'grant', 20000, 'settled', now(), 'first_publish');

select throws_ok (
  format (
    $$ insert into public.transactions (owner_id, transaction_type, credits, status, completed_at, grant_reason)
       values (%L, 'grant', 20000, 'settled', now(), 'first_top_up') $$,
    (select drafter from let_fixtures)
  ),
  '23505'::text,
  null::text,
  'the index still refuses a second first-action grant on one owner'
);

select throws_ok (
  format (
    $$ update public.transactions set grant_reason = 'first_top_up'
       where owner_id = %L and transaction_type = 'grant' $$,
    (select drafter from let_fixtures)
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
    $$ insert into public.transactions (owner_id, transaction_type, credits, status, completed_at, grant_reason)
       values (%L, 'grant', 20000, 'settled', now(), 'signup') $$,
    (select topper from let_fixtures)
  ),
  '23514'::text,
  null::text,
  'a grant names a known reason'
);

select * from finish ();

rollback;
