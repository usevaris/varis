-- supabase/tests/waitlist_test.sql
--
-- join_waitlist and private.waitlist: normalising, deduplicating, rejecting
-- junk, storing location, rate limiting per visitor, capping sends, and
-- staying out of reach of browsers.
--
-- IP hashes are fixed 64-character hex strings. The function stores whatever
-- the server action hashed, so only the shape matters. now() is fixed for the
-- whole transaction, so every row here counts as recent.

begin;
select plan(17);

-- Joining ---------------------------------------------------------------------

select is(
  public.join_waitlist('  Ada@Example.test ', repeat('a', 64), 'ng', 'LA', 'Lagos'),
  'joined',
  'a new email joins, and its acknowledgement may be sent'
);

select is(
  (select email from private.waitlist where email = 'ada@example.test'),
  'ada@example.test',
  'the email is stored trimmed and lowercased'
);

select is(
  (select array[country_code, region, city] from private.waitlist
   where email = 'ada@example.test'),
  array['NG', 'LA', 'Lagos'],
  'location is stored, with the country code uppercased'
);

select is(
  public.join_waitlist('ADA@EXAMPLE.TEST', repeat('b', 64)),
  'already_listed',
  'a different case of the same email is already listed'
);

select is(
  (select count(*)::int from private.waitlist where email = 'ada@example.test'),
  1,
  'duplicates add no row'
);

select is(
  public.join_waitlist('odd@example.test', repeat('b', 64), 'Nigeria', 'Lagos State', ''),
  'joined',
  'odd location headers do not fail the sign-up'
);

select is(
  (select array[country_code, region, city] from private.waitlist
   where email = 'odd@example.test'),
  array[null, null, null]::text[],
  'location that does not fit is stored as null'
);

select throws_ok(
  $$ select public.join_waitlist('not-an-email', repeat('a', 64)) $$,
  '22023'::text,
  null::text,
  'junk is rejected'
);

select throws_ok(
  $$ select public.join_waitlist('grace@example.test', '203.0.113.7') $$,
  '22023'::text,
  null::text,
  'a raw IP, not a hash, is rejected'
);

-- Per-visitor limit ------------------------------------------------------------------
--
-- Five new sign-ups per IP hash per ten minutes. The calls above used a and
-- b, so c starts clean.

select is(
  (select array_agg(public.join_waitlist(format('user%s@example.test', n), repeat('c', 64)) order by n)
   from generate_series(1, 5) as n),
  array['joined', 'joined', 'joined', 'joined', 'joined'],
  'five sign-ups from one visitor are allowed'
);

select is(
  public.join_waitlist('sixth@example.test', repeat('c', 64)),
  'rate_limited',
  'the sixth sign-up from the same visitor within ten minutes is refused'
);

select is(
  (select count(*)::int from private.waitlist where email = 'sixth@example.test'),
  0,
  'a refused sign-up writes nothing'
);

select is(
  public.join_waitlist('user1@example.test', repeat('c', 64)),
  'rate_limited',
  'a limited visitor is refused even for an email already listed'
);

select is(
  public.join_waitlist('other@example.test', repeat('d', 64)),
  'joined',
  'another visitor is unaffected'
);

-- Hourly send cap -----------------------------------------------------------------------
--
-- Fill the last hour up to the cap of 100 sign-ups, spread across visitors so
-- no single one hits the per-visitor limit.

insert into private.waitlist (email, ip_hash)
select format('filler%s@example.test', n), lpad(to_hex(n), 64, '0')
from generate_series(
  1,
  100 - (select count(*)::int from private.waitlist
         where created_at > now() - interval '1 hour')
) as n;

select is(
  public.join_waitlist('capped@example.test', repeat('f', 64)),
  'joined_quiet',
  'past the hourly send cap, a new email still joins, without an acknowledgement'
);

select is(
  (select count(*)::int from private.waitlist where email = 'capped@example.test'),
  1,
  'the quiet sign-up is on the list'
);

-- Access ------------------------------------------------------------------------------------

select ok(
  not has_function_privilege('anon', 'public.join_waitlist(text, text, text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.join_waitlist(text, text, text, text, text)', 'execute'),
  'only service_role can join someone to the waitlist'
);

select * from finish();
rollback;
