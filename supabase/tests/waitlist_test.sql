-- supabase/tests/waitlist_test.sql
--
-- join_waitlist and private.waitlist: normalising, deduplicating, rejecting
-- junk, and staying out of reach of browsers.

begin;
select plan(9);

select is(
  public.join_waitlist('  Ada@Example.test '),
  true,
  'a new email joins and reports new'
);

select is(
  (select email from private.waitlist where email = 'ada@example.test'),
  'ada@example.test',
  'the email is stored trimmed and lowercased'
);

select is(
  public.join_waitlist('ada@example.test'),
  false,
  'the same email again reports already listed'
);

select is(
  public.join_waitlist('ADA@EXAMPLE.TEST'),
  false,
  'a different case of the same email is the same entry'
);

select is(
  (select count(*)::int from private.waitlist where email = 'ada@example.test'),
  1,
  'duplicates add no row'
);

select throws_ok(
  $$ select public.join_waitlist('not-an-email') $$,
  '22023'::text,
  null::text,
  'junk is rejected'
);

select throws_ok(
  format($$ select public.join_waitlist(%L) $$, repeat('a', 250) || '@x.io'),
  '22023'::text,
  null::text,
  'an address over 254 characters is rejected'
);

select ok(
  not has_function_privilege('anon', 'public.join_waitlist(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.join_waitlist(text)', 'execute'),
  'only service_role can join someone to the waitlist'
);

select ok(
  not has_table_privilege('service_role', 'private.waitlist', 'select'),
  'service_role cannot read the waitlist table directly'
);

select * from finish();
rollback;
