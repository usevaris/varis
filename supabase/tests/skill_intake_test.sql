-- supabase/tests/skill_intake_test.sql
--
-- submit_skill_intake and private.skill_intakes: normalising, updating on a
-- repeat email, keeping first-touch UTM tags, rejecting bad input, and
-- staying out of reach of browsers.

begin;
select plan(22);

-- Creating -----------------------------------------------------------------------

select is(
  public.submit_skill_intake(
    '  Ada@Example.test ', '  Ada Lovelace ', 'yes',
    'https://github.com/ada/analytical-skills',
    ' Newsletter ', 'email', 'launch'
  ),
  'created',
  'a new email creates a row, and its acknowledgement may be sent'
);

select is(
  (select array[email, name, charge_intent, repo_url]
   from private.skill_intakes where email = 'ada@example.test'),
  array['ada@example.test', 'Ada Lovelace', 'yes', 'https://github.com/ada/analytical-skills'],
  'the email is trimmed and lowercased, and the name trimmed'
);

select is(
  (select array[utm_source, utm_medium, utm_campaign]
   from private.skill_intakes where email = 'ada@example.test'),
  array['newsletter', 'email', 'launch'],
  'UTM tags are cleaned as on public.users'
);

-- Updating -------------------------------------------------------------------------

select is(
  public.submit_skill_intake(
    'ADA@EXAMPLE.TEST', 'Ada King', 'maybe',
    'https://github.com/ada/engine-skills',
    'x', 'social', 'other'
  ),
  'updated',
  'a different case of the same email updates, and sends nothing'
);

select is(
  (select count(*)::int from private.skill_intakes where email = 'ada@example.test'),
  1,
  'a repeat email adds no row'
);

select is(
  (select array[name, charge_intent, repo_url]
   from private.skill_intakes where email = 'ada@example.test'),
  array['Ada King', 'maybe', 'https://github.com/ada/engine-skills'],
  'the answers are replaced with the latest'
);

select is(
  (select array[utm_source, utm_medium, utm_campaign]
   from private.skill_intakes where email = 'ada@example.test'),
  array['newsletter', 'email', 'launch'],
  'first-touch UTM tags are kept'
);

select ok(
  (select updated_at >= created_at from private.skill_intakes where email = 'ada@example.test'),
  'updated_at moves with the update'
);

select is(
  public.submit_skill_intake('grace@example.test', 'Grace', 'no', 'https://github.com/grace/cobol'),
  'created',
  'UTM tags are optional'
);

select public.submit_skill_intake(
  'grace@example.test', 'Grace', 'no', 'https://github.com/grace/cobol', 'Late', null, null
);

select is(
  (select utm_source from private.skill_intakes where email = 'grace@example.test'),
  'late',
  'a row with no UTM tags takes the next set it is given'
);

-- Rejecting ------------------------------------------------------------------------

select throws_ok(
  $$ select public.submit_skill_intake('not-an-email', 'A', 'yes', 'https://github.com/a/b') $$,
  '22023', 'email',
  'a malformed email is refused'
);

select throws_ok(
  $$ select public.submit_skill_intake('a@example.test', '   ', 'yes', 'https://github.com/a/b') $$,
  '22023', 'name',
  'a blank name is refused'
);

select throws_ok(
  $$ select public.submit_skill_intake('a@example.test', repeat('n', 101), 'yes', 'https://github.com/a/b') $$,
  '22023', 'name',
  'a name over 100 characters is refused'
);

select throws_ok(
  $$ select public.submit_skill_intake('a@example.test', 'A', 'perhaps', 'https://github.com/a/b') $$,
  '22023', 'charge_intent',
  'an answer outside yes, maybe, and no is refused'
);

select throws_ok(
  $$ select public.submit_skill_intake('a@example.test', 'A', 'yes', 'https://gitlab.com/a/b') $$,
  '22023', 'repo_url',
  'a repo URL off GitHub is refused'
);

select throws_ok(
  $$ select public.submit_skill_intake('a@example.test', 'A', 'yes', 'https://github.com/a') $$,
  '22023', 'repo_url',
  'a GitHub URL with no repository is refused'
);

select throws_ok(
  $$ select public.submit_skill_intake('a@example.test', 'A', 'yes', 'https://github.com/a/b/tree/main') $$,
  '22023', 'repo_url',
  'a GitHub URL deeper than the repository is refused'
);

select throws_ok(
  $$ select public.submit_skill_intake('a@example.test', 'A', 'yes', 'https://github.com/-a/b') $$,
  '22023', 'repo_url',
  'an owner starting with a hyphen is refused'
);

select throws_ok(
  $$ select public.submit_skill_intake('a@example.test', 'A', 'yes', 'https://github.com/a/..') $$,
  '22023', 'repo_url',
  'a repository named .. is refused'
);

select is(
  (select count(*)::int from private.skill_intakes where email = 'a@example.test'),
  0,
  'a refused submission writes nothing'
);

-- Access ---------------------------------------------------------------------------

select ok(
  not has_function_privilege('anon', 'public.submit_skill_intake(text, text, text, text, text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.submit_skill_intake(text, text, text, text, text, text, text)', 'execute'),
  'only service_role can submit an intake'
);

select ok(
  not has_table_privilege('anon', 'private.skill_intakes', 'select')
  and not has_table_privilege('authenticated', 'private.skill_intakes', 'select'),
  'no browser can read the intakes'
);

select * from finish();
rollback;
