-- supabase/tests/grant_coupon_test.sql
--
-- Grant coupons: only a platform admin mints them, up to $100; each pays
-- once, to whoever redeems it first, as a settled grant row; an owner may
-- redeem any number; and a coupon counts as the owner's grant, so it blocks a
-- later $2 first-action grant but not the other way round.
--
-- throws_ok uses the four-argument form with ::text casts, as in
-- grant_test.sql.

begin;

select plan (31);

-- Reachability ---------------------------------------------------------------

create temporary table let_coupon_functions as
select f::regprocedure as fn
from unnest (array[
  'public.admin_mint_grant_coupon(uuid, integer, timestamptz)',
  'public.admin_grant_coupons(uuid, integer)',
  'public.redeem_grant_coupon(text, uuid, text)'
]) as f;

select is (
  (select coalesce (array_agg (fn::text order by 1), '{}')
   from let_coupon_functions
   where has_function_privilege ('anon', fn::oid, 'execute')
     or has_function_privilege ('authenticated', fn::oid, 'execute')),
  '{}'::text[],
  'no browser can mint, list, or redeem a coupon'
);

select is (
  (select count (*)::integer
   from let_coupon_functions
   where has_function_privilege ('service_role', fn::oid, 'execute')),
  3,
  'service_role can, for the server actions'
);

-- Fixtures -------------------------------------------------------------------
--
-- An admin who mints, two buyers who race for one code, and an owner that
-- already had its $2 first-action grant.

insert into auth.users (id, email)
values
  ('00000000-0000-0000-0000-0000000000c1', 'coupon-admin@test.usevaris.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'coupon-buyer@test.usevaris.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'coupon-rival@test.usevaris.com'),
  ('00000000-0000-0000-0000-0000000000c4', 'coupon-granted@test.usevaris.com');

insert into private.platform_admins (user_id)
values ('00000000-0000-0000-0000-0000000000c1');

create temporary table let_fixtures as
select
  '00000000-0000-0000-0000-0000000000c1'::uuid as admin_user,
  '00000000-0000-0000-0000-0000000000c2'::uuid as buyer_user,
  '00000000-0000-0000-0000-0000000000c3'::uuid as rival_user,
  '00000000-0000-0000-0000-0000000000c4'::uuid as granted_user,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-0000000000c2') as buyer,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-0000000000c3') as rival,
  (select owner_id from public.members
    where user_id = '00000000-0000-0000-0000-0000000000c4') as granted;

create function pg_temp.grants (arg_owner_id text)
returns text
language sql
as $$
  select coalesce (
    string_agg (t.credits || ':' || t.grant_reason, ',' order by t.credits),
    'none'
  )
  from public.transactions as t
  where t.owner_id = arg_owner_id and t.transaction_type = 'grant';
$$;

-- Codes ----------------------------------------------------------------------

select is (
  (select count (*)::integer
   from generate_series (1, 500)
   where private.generate_coupon_code () !~ '^[0-9A-HJKMNP-TV-Z]{8}$'),
  0,
  'every generated code is eight characters of Crockford base32'
);

-- Minting --------------------------------------------------------------------

select throws_ok (
  format (
    $$ select * from public.admin_mint_grant_coupon (%L, 200000, now() + interval '7 days') $$,
    (select buyer_user from let_fixtures)
  ),
  '42501'::text,
  null::text,
  'only a platform admin mints'
);

select throws_ok (
  format (
    $$ select * from public.admin_mint_grant_coupon (%L, 1000100, now() + interval '7 days') $$,
    (select admin_user from let_fixtures)
  ),
  '22023'::text,
  null::text,
  'nothing above $100'
);

select throws_ok (
  format (
    $$ select * from public.admin_mint_grant_coupon (%L, 0, now() + interval '7 days') $$,
    (select admin_user from let_fixtures)
  ),
  '22023'::text,
  null::text,
  'nothing at zero'
);

select throws_ok (
  format (
    $$ select * from public.admin_mint_grant_coupon (%L, 150, now() + interval '7 days') $$,
    (select admin_user from let_fixtures)
  ),
  '22023'::text,
  null::text,
  'nothing between whole cents'
);

select throws_ok (
  format (
    $$ select * from public.admin_mint_grant_coupon (%L, 200000, now() - interval '1 minute') $$,
    (select admin_user from let_fixtures)
  ),
  '22023'::text,
  null::text,
  'nothing that has already expired'
);

select throws_ok (
  format (
    $$ select * from public.admin_mint_grant_coupon (%L, 200000, null) $$,
    (select admin_user from let_fixtures)
  ),
  '22023'::text,
  null::text,
  'nothing without an expiry'
);

create temporary table let_coupons as
select
  (select m.code from public.admin_mint_grant_coupon (
    (select admin_user from let_fixtures), 200000, now() + interval '7 days') as m) as first_code,
  (select m.code from public.admin_mint_grant_coupon (
    (select admin_user from let_fixtures), 1000000, now() + interval '7 days') as m) as second_code,
  (select m.code from public.admin_mint_grant_coupon (
    (select admin_user from let_fixtures), 200000, now() + interval '7 days') as m) as third_code,
  (select m.code from public.admin_mint_grant_coupon (
    (select admin_user from let_fixtures), 100, now() + interval '7 days') as m) as unused_code;

select ok (
  (select first_code ~ '^[0-9A-HJKMNP-TV-Z]{8}$' and second_code <> first_code from let_coupons),
  'minting returns a fresh eight-character code'
);

select is (
  (select c.created_by_user_id from private.grant_coupons as c
    where c.code = (select first_code from let_coupons)),
  (select admin_user from let_fixtures),
  'and records who minted it'
);

select ok (
  (select c.expires_at between now() + interval '7 days' - interval '1 second'
     and now() + interval '7 days'
   from private.grant_coupons as c
   where c.code = (select first_code from let_coupons)),
  'and when it expires'
);

-- Redeeming ------------------------------------------------------------------

select throws_ok (
  format (
    $$ select * from public.redeem_grant_coupon (%L, %L, %L) $$,
    (select buyer from let_fixtures), (select rival_user from let_fixtures),
    (select first_code from let_coupons)
  ),
  '42501'::text,
  null::text,
  'a user cannot redeem for an owner they do not belong to'
);

select throws_ok (
  format (
    $$ select * from public.redeem_grant_coupon (%L, %L, 'not-a-code') $$,
    (select buyer from let_fixtures), (select buyer_user from let_fixtures)
  ),
  'P0002'::text,
  'coupon_invalid'::text,
  'a wrong code is invalid'
);

select is (
  (select r.credits from public.redeem_grant_coupon (
    (select buyer from let_fixtures), (select buyer_user from let_fixtures),
    (select first_code from let_coupons)) as r),
  200000,
  'redeeming returns the credits added'
);

select is (
  pg_temp.grants ((select buyer from let_fixtures)),
  '200000:coupon',
  'as one coupon grant row'
);

select is (
  (select available_credits from public.balances
    where owner_id = (select buyer from let_fixtures)),
  200000::bigint,
  'on the owner''s balance at once'
);

select ok (
  (select c.consumed_by_user_id = (select buyer_user from let_fixtures)
      and c.consumed_owner_id = (select buyer from let_fixtures)
      and c.consumed_at is not null
      and c.transaction_id = (
        select t.id from public.transactions as t
        where t.owner_id = (select buyer from let_fixtures)
          and t.grant_reason = 'coupon')
   from private.grant_coupons as c
   where c.code = (select first_code from let_coupons)),
  'the coupon records who redeemed it, for which owner, when, and the row it wrote'
);

select throws_ok (
  format (
    $$ select * from public.redeem_grant_coupon (%L, %L, %L) $$,
    (select rival from let_fixtures), (select rival_user from let_fixtures),
    (select first_code from let_coupons)
  ),
  'P0002'::text,
  'coupon_invalid'::text,
  'a used code is invalid for anyone else'
);

select throws_ok (
  format (
    $$ select * from public.redeem_grant_coupon (%L, %L, %L) $$,
    (select buyer from let_fixtures), (select buyer_user from let_fixtures),
    (select first_code from let_coupons)
  ),
  'P0002'::text,
  'coupon_invalid'::text,
  'and for the owner that used it'
);

select is (
  pg_temp.grants ((select rival from let_fixtures)),
  'none',
  'a failed redeem writes no money row'
);

select is (
  (select r.credits from public.redeem_grant_coupon (
    (select buyer from let_fixtures), (select buyer_user from let_fixtures),
    (select second_code from let_coupons)) as r),
  1000000,
  'an owner may redeem a second coupon'
);

-- Coupons and the $2 grant ---------------------------------------------------

select is (
  private.grant_first_action_credits ((select buyer from let_fixtures), 'first_top_up'),
  null,
  'an owner that redeemed a coupon earns no $2 first-action grant'
);

select is (
  pg_temp.grants ((select buyer from let_fixtures)),
  '200000:coupon,1000000:coupon',
  'so its grants are the two coupons'
);

select private.grant_first_action_credits ((select granted from let_fixtures), 'first_invocation');

select is (
  (select r.credits from public.redeem_grant_coupon (
    (select granted from let_fixtures), (select granted_user from let_fixtures),
    (select third_code from let_coupons)) as r),
  200000,
  'an owner that had the $2 grant can still redeem a coupon'
);

select is (
  pg_temp.grants ((select granted from let_fixtures)),
  '20000:first_invocation,200000:coupon',
  'and keeps both'
);

-- Expiry ---------------------------------------------------------------------
--
-- Backdated by hand: minting refuses an expiry in the past.

create temporary table let_expired as
select m.code
from public.admin_mint_grant_coupon (
  (select admin_user from let_fixtures), 200000, now() + interval '7 days') as m;

update private.grant_coupons
set created_at = now() - interval '10 days', expires_at = now() - interval '1 day'
where code = (select code from let_expired);

select throws_ok (
  format (
    $$ select * from public.redeem_grant_coupon (%L, %L, %L) $$,
    (select rival from let_fixtures), (select rival_user from let_fixtures),
    (select code from let_expired)
  ),
  'P0002'::text,
  'coupon_expired'::text,
  'an expired code does not redeem, and says why'
);

-- Listing --------------------------------------------------------------------

select throws_ok (
  format (
    $$ select * from public.admin_grant_coupons (%L, 10) $$,
    (select buyer_user from let_fixtures)
  ),
  '42501'::text,
  null::text,
  'only a platform admin lists coupons'
);

select is (
  (select l.consumed_by_email from public.admin_grant_coupons (
    (select admin_user from let_fixtures), 100) as l
   where l.code = (select first_code from let_coupons)),
  'coupon-buyer@test.usevaris.com',
  'the list shows who redeemed each coupon'
);

-- The guarantees -------------------------------------------------------------

select throws_ok (
  format (
    $$ update private.grant_coupons set consumed_at = now() where code = %L $$,
    (select unused_code from let_coupons)
  ),
  '23514'::text,
  null::text,
  'a coupon is consumed with every trace or not at all'
);

select throws_ok (
  format (
    $$ update private.grant_coupons
       set consumed_owner_id = %L, consumed_at = now(),
           transaction_id = (select transaction_id from private.grant_coupons
                             where code = %L)
       where code = %L $$,
    (select rival from let_fixtures),
    (select first_code from let_coupons),
    (select third_code from let_coupons)
  ),
  '23505'::text,
  null::text,
  'no two coupons share one grant row'
);

select * from finish ();

rollback;
