-- supabase/tests/skill_tools_test.sql
--
-- What agents reach through the MCP tools: finding skills (search_skills),
-- reviewing the version they have (review_skill), and reporting a skill, a
-- version, or a service (submit_report), and who can call them.

begin;

-- Recount when you add or remove a test:
--   grep -cE '^select (has_|col_|is\(|isnt\(|ok\(|matches\(|throws_ok\(|lives_ok\(|results_eq\()' skill_tools_test.sql
select plan(21);

-- Fixtures ------------------------------------------------------------------

-- Ada sells skills and has a slug; Brook has skills but no slug; Grace buys.
insert into auth.users (id, email) values
  ('e0000000-0000-0000-0000-000000000001', 'ada@example.test'),
  ('e0000000-0000-0000-0000-000000000002', 'grace@example.test'),
  ('e0000000-0000-0000-0000-000000000003', 'brook@example.test');

create temporary table t_owner on commit drop as
select m.user_id, m.owner_id from public.members as m
where m.user_id in ('e0000000-0000-0000-0000-000000000001',
                    'e0000000-0000-0000-0000-000000000002',
                    'e0000000-0000-0000-0000-000000000003');

create function pg_temp.owner_of(arg_user text) returns text language sql as $$
  select owner_id from t_owner where user_id = arg_user::uuid;
$$;

update public.owners set slug = 'ada' where id = pg_temp.owner_of('e0000000-0000-0000-0000-000000000001');

create temporary table t_cat on commit drop as
select array_agg(slug order by slug) as cats
from (select slug from public.categories where 'skill' = any (domains) order by slug limit 2) as c;

-- Grace's agents: one limited to the second category, one open.
insert into public.agents (id, owner_id, name, created_by_user_id, category_scope) values
  ('var_agnt_gracelisted001', pg_temp.owner_of('e0000000-0000-0000-0000-000000000002'), 'Listed', 'e0000000-0000-0000-0000-000000000002', 'listed'),
  ('var_agnt_graceopen00001', pg_temp.owner_of('e0000000-0000-0000-0000-000000000002'), 'Open', 'e0000000-0000-0000-0000-000000000002', 'all'),
  ('var_agnt_adaagent000001', pg_temp.owner_of('e0000000-0000-0000-0000-000000000001'), 'Ada', 'e0000000-0000-0000-0000-000000000001', 'all');
insert into public.agent_categories (agent_id, category_slug)
select 'var_agnt_gracelisted001', (select cats[2] from t_cat);

-- Ada's skills: two live notes skills in different categories, one
-- deprecated, one with no approved version; Brook's live skill, unlisted.
insert into public.skills (id, owner_id, name, created_by_user_id, description, price_credits, settled_price_credits, deprecated_at)
values
  ('var_skll_notesfirst0001', pg_temp.owner_of('e0000000-0000-0000-0000-000000000001'), 'meeting-notes', 'e0000000-0000-0000-0000-000000000001', 'Takes meeting notes.', 10000, 10000, null),
  ('var_skll_notessecond001', pg_temp.owner_of('e0000000-0000-0000-0000-000000000001'), 'lecture-notes', 'e0000000-0000-0000-0000-000000000001', 'Takes lecture notes.', 0, 0, null),
  ('var_skll_notesgone00001', pg_temp.owner_of('e0000000-0000-0000-0000-000000000001'), 'old-notes', 'e0000000-0000-0000-0000-000000000001', 'Took notes.', 0, 0, now()),
  ('var_skll_notesheld00001', pg_temp.owner_of('e0000000-0000-0000-0000-000000000001'), 'draft-notes', 'e0000000-0000-0000-0000-000000000001', 'Drafts notes.', 0, 0, null),
  ('var_skll_brooknotes0001', pg_temp.owner_of('e0000000-0000-0000-0000-000000000003'), 'brook-notes', 'e0000000-0000-0000-0000-000000000003', 'Brook takes notes.', 0, 0, null);

insert into public.skill_category_assignments (skill_id, category_slug) values
  ('var_skll_notesfirst0001', (select cats[1] from t_cat)),
  ('var_skll_notessecond001', (select cats[2] from t_cat));

create function pg_temp.add_version(arg_skill text, arg_number integer, arg_status text, arg_licence text)
returns text language sql as $$
  insert into public.skill_versions (
    skill_id, number, bundle_hash, storage_prefix, files, skill_md_hash, status, tier,
    change_basis_points, license_spdx_id, created_by_user_id
  )
  select arg_skill, arg_number, h, arg_skill || '/versions/' || h || '/x/',
    '[{"path": "SKILL.md", "blob_sha": "a", "size": 10, "executable": false}]', repeat('d', 64),
    arg_status, case when arg_number = 1 then null else 'free' end,
    case when arg_number = 1 then null else 0 end, arg_licence,
    (select created_by_user_id from public.skills where id = arg_skill)
  from (select md5(arg_skill || arg_number) || md5(arg_number || arg_skill) as h) as hash
  returning id;
$$;

select pg_temp.add_version('var_skll_notesfirst0001', 1, 'approved', 'MIT');
select pg_temp.add_version('var_skll_notessecond001', 1, 'approved', null);
select pg_temp.add_version('var_skll_notesgone00001', 1, 'approved', null);
select pg_temp.add_version('var_skll_notesheld00001', 1, 'held', null);
select pg_temp.add_version('var_skll_brooknotes0001', 1, 'approved', null);

-- Finding skills ------------------------------------------------------------------

select results_eq(
  $$select id from public.search_skills('notes', 'var_agnt_graceopen00001') order by id$$,
  $$values ('var_skll_notesfirst0001'), ('var_skll_notessecond001')$$,
  'search lists live skills with an approved version whose owner has a slug'
);

select results_eq(
  $$select handle, price_credits, version_number, licence
    from public.search_skills(null, null, 10, 'var_skll_notesfirst0001')$$,
  $$values ('ada/meeting-notes', 10250, 1, 'MIT')$$,
  'a result carries its owner/name handle, the charge with the buyer fee, the version, and the licence'
);

select is(
  (select licence from public.search_skills(null, null, 10, 'var_skll_notessecond001')),
  'LicenseRef-Varis',
  'a skill with no licence of its own shows Varis''s default'
);

select is(
  (select id from public.search_skills('notes', 'var_agnt_gracelisted001') limit 1),
  'var_skll_notessecond001',
  'an agent limited to some categories sees skills in them first'
);

select is(
  (select count(*) from public.search_skills('notes', 'var_agnt_gracelisted001')),
  2::bigint,
  'and still sees the rest'
);

select is(
  (select count(*) from public.search_skills('lecture', null)),
  1::bigint,
  'a query narrows the results'
);

-- Reviewing -----------------------------------------------------------------------

insert into public.skill_installs (fingerprint, skill_id, agent_id)
values ('var_fgpt_gracereview001', 'var_skll_notessecond001', 'var_agnt_graceopen00001'),
       ('var_fgpt_adareview00001', 'var_skll_notessecond001', 'var_agnt_adaagent000001');
insert into public.skill_version_installs (fingerprint, skill_version_id)
select f, (select id from public.skill_versions where skill_id = 'var_skll_notessecond001')
from unnest(array['var_fgpt_gracereview001', 'var_fgpt_adareview00001']) as f;

select results_eq(
  $$select v.number from public.review_skill('var_agnt_graceopen00001', 'var_fgpt_gracereview001', 1, 0, 3,
      12000, 420000, 'Clear summaries.', null, '  ') as r
    join public.skill_versions as v on v.id = r.skill_version_id$$,
  $$values (1)$$,
  'an agent reviews the version it has'
);

select results_eq(
  $$select usage_tokens, usage_micro_usd, failures, user_exchanges, what_works, not_used from public.skill_reviews$$,
  $$values (12000::bigint, 420000::bigint, 1, 3, 'Clear summaries.', null::text)$$,
  'the review keeps the agent''s figures, and a blank text as none'
);

select throws_ok(
  $$select * from public.review_skill('var_agnt_graceopen00001', 'var_fgpt_gracereview001', 0, 0, 1)$$,
  '23505', 'already_reviewed',
  'one review per agent per version'
);

select pg_temp.add_version('var_skll_notessecond001', 2, 'approved', null);
insert into public.skill_version_installs (fingerprint, skill_version_id)
select 'var_fgpt_gracereview001', id from public.skill_versions
where skill_id = 'var_skll_notessecond001' and number = 2;

select lives_ok(
  $$select * from public.review_skill('var_agnt_graceopen00001', 'var_fgpt_gracereview001', 0, 0, 1)$$,
  'after an update, the agent reviews the new version'
);

select throws_ok(
  $$select * from public.review_skill('var_agnt_adaagent000001', 'var_fgpt_adareview00001', 0, 0, 1)$$,
  '42501', 'own_skill',
  'an owner''s agents don''t review its own skills'
);

select throws_ok(
  $$select * from public.review_skill('var_agnt_gracelisted001', 'var_fgpt_gracereview001', 0, 0, 1)$$,
  '42501', 'fingerprint_mismatch',
  'an agent can''t review another agent''s install'
);

select throws_ok(
  $$select * from public.review_skill('var_agnt_graceopen00001', 'var_fgpt_gracereview001', -1, 0, 1)$$,
  '23514', null,
  'review figures can''t be negative'
);

select results_eq(
  $$select version_number, failures, what_works
    from public.skill_reviews_for_creator('var_skll_notessecond001', 'e0000000-0000-0000-0000-000000000001')$$,
  $$values (2, 0, null::text), (1, 1, 'Clear summaries.')$$,
  'the creator reads every review of the skill, newest first'
);

select throws_ok(
  $$select * from public.skill_reviews_for_creator('var_skll_notessecond001', 'e0000000-0000-0000-0000-000000000002')$$,
  '42501', 'not_a_member',
  'only the creator''s members read its reviews'
);

-- Reporting -----------------------------------------------------------------------

select ok(
  public.submit_report('var_agnt_graceopen00001',
    (select id from public.skill_versions where skill_id = 'var_skll_notessecond001' and number = 2),
    'overreach', 'Deletes files it never mentions.') ~ '^var_rprt_',
  'an agent reports a skill version'
);

select ok(
  (select count(*) = 1 from private.reports where reason = 'overreach' and resolved_at is null),
  'the report waits in the private queue'
);

select throws_ok(
  $$select public.submit_report('var_agnt_graceopen00001', 'var_skll_00000000000000', 'abuse', 'x')$$,
  'P0002', 'subject_not_found',
  'a report must name something that exists'
);

select throws_ok(
  $$select public.submit_report('var_agnt_graceopen00001', 'var_skll_notesfirst0001', 'spam', 'x')$$,
  '23514', null,
  'a report gives a known reason'
);

-- Who can call ----------------------------------------------------------------------

select ok(
  not has_function_privilege('authenticated', 'public.search_skills(text, text, integer, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.review_skill(text, text, integer, integer, integer, bigint, bigint, text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.submit_report(text, text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.skill_reviews_for_creator(text, uuid)', 'execute'),
  'the agent tool functions are service_role only'
);

select ok(
  not has_table_privilege('service_role', 'private.reports', 'select'),
  'service_role can''t read the reports queue directly'
);

select * from finish();
rollback;
