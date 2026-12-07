-- supabase/tests/skills_test.sql
--
-- Publishing skills: a first version from a push, listing-only updates and
-- the 30-day price window, the version order, the source rules (N4, L3, L4),
-- deprecation and successors, immutable versions, storage layout, and who
-- can read what.

begin;

-- Recount when you add or remove a test:
--   grep -cE '^select (has_|col_|is\(|isnt\(|ok\(|matches\(|throws_ok\(|lives_ok\(|results_eq\()' skills_test.sql
select plan(77);

-- Fixtures ------------------------------------------------------------------

-- Ada and Grace each sign up, and each gets an owner of their own.
insert into auth.users (id, email) values
  ('c0000000-0000-0000-0000-000000000001', 'ada@example.test'),
  ('c0000000-0000-0000-0000-000000000002', 'grace@example.test'),
  ('c0000000-0000-0000-0000-000000000003', 'brook@example.test');

create temporary table t_owner on commit drop as
select m.user_id, m.owner_id
from public.members as m
where m.user_id in ('c0000000-0000-0000-0000-000000000001',
                    'c0000000-0000-0000-0000-000000000002',
                    'c0000000-0000-0000-0000-000000000003');

-- Ada and Grace pick their slugs, as the dashboard asks before a first
-- publish. Brook doesn't.
update public.owners set slug = 'ada-skills'
where id = (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001');
update public.owners set slug = 'grace-skills'
where id = (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000002');

create temporary table t_ids (key text primary key, value text) on commit drop;

-- Ada connects her GitHub account and pushes to two repositories.
select public.connect_github_installation(
  6001,
  (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
  'c0000000-0000-0000-0000-000000000001', 9101, 'ada', 'User');

select public.record_github_delivery('sk-d1', 6001, 8001, 'ada/skills',
  repeat('1', 40), 'refs/heads/main', 1101, 'ada');
select public.record_github_delivery('sk-d2', 6001, 8002, 'ada/more-skills',
  repeat('2', 40), 'refs/heads/main', 1101, 'ada');
select public.record_github_delivery('sk-d3', 6001, 8001, 'ada/skills',
  repeat('3', 40), 'refs/heads/main', 1101, 'ada');
-- A later push than sk-d1: one transaction's now() never moves on its own.
update public.github_deliveries set received_at = received_at + interval '1 minute' where id = 'sk-d3';

-- A skill category and a service-only one, from the real list.
create temporary table t_cat on commit drop as
select
  (select slug from public.categories where 'skill' = any (domains) order by slug limit 1) as skill_cat,
  (select slug from public.categories where domains = '{service}' order by slug limit 1) as service_cat;

-- A version's fields, with its files stored under the skill's folder.
create function pg_temp.version(arg_skill_id text, arg_name text, arg_bundle text)
returns jsonb language sql as $$
  select jsonb_build_object(
    'bundle_hash', repeat(arg_bundle, 64),
    'storage_prefix', arg_skill_id || '/versions/' || repeat(arg_bundle, 64) || '/' || arg_name || '/',
    'files', '[{"path": "SKILL.md", "blob_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "size": 120, "executable": false},
               {"path": "scripts/run.sh", "blob_sha": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "size": 300, "executable": true}]'::jsonb,
    'skill_md_hash', repeat('d', 64),
    'description', 'Writes release notes.',
    'license_spdx_id', 'MIT', 'license_file', null,
    'status', 'approved', 'tier', null);
$$;

-- publish(name, expected, predecessor, source, listing, bundle?) for Ada,
-- with the existing skill's ID, or a new one.
create function pg_temp.publish(
  arg_name text, arg_expected text, arg_predecessor text, arg_source jsonb,
  arg_listing jsonb, arg_bundle text
)
returns table (published_skill_id text, published_version_id text, published_version_number integer, skill_created boolean)
language sql as $$
  with skill as (
    select coalesce(
      (select s.id from public.skills as s
       where s.name = arg_name
         and s.owner_id = (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001')),
      public.new_skill_id()) as id
  )
  select p.* from skill, public.publish_skill(
    (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
    'c0000000-0000-0000-0000-000000000001',
    skill.id, arg_name, arg_expected, arg_predecessor, arg_source, arg_listing,
    case when arg_bundle is null then null else pg_temp.version(skill.id, arg_name, arg_bundle) end
  ) as p;
$$;

create function pg_temp.github(arg_delivery text, arg_repo bigint, arg_tree text)
returns jsonb language sql as $$
  select jsonb_build_object('kind', 'github', 'repository_id', arg_repo,
    'delivery_id', arg_delivery, 'tree_sha', repeat(arg_tree, 40), 'source_path', 'release-notes');
$$;

create function pg_temp.latest(arg_key text)
returns text language sql as $$
  select v.id from public.skill_versions as v
  where v.skill_id = (select value from t_ids where key = arg_key)
  order by v.number desc limit 1;
$$;

-- Structure -----------------------------------------------------------------

select has_table('public', 'skills', 'skills exists');
select has_table('public', 'skill_versions', 'skill_versions exists');
select has_table('public', 'skill_link_requests', 'skill_link_requests exists');

select ok(
  (select bool_and(relrowsecurity) from pg_class
   where oid in ('public.skills'::regclass, 'public.skill_category_assignments'::regclass,
                 'public.skill_versions'::regclass, 'public.skill_link_requests'::regclass)),
  'RLS is on for every skill table'
);

select ok(
  has_function_privilege('service_role',
    'public.publish_skill(text, uuid, text, text, text, text, jsonb, jsonb, jsonb)', 'execute')
  and not has_function_privilege('authenticated',
    'public.publish_skill(text, uuid, text, text, text, text, jsonb, jsonb, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.approve_skill_link(bigint, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.new_skill_id()', 'execute'),
  'the publishing functions are service_role only'
);

-- A first version from a push ----------------------------------------------------

select throws_ok(
  $$select * from public.publish_skill(
      (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000002'),
      'c0000000-0000-0000-0000-000000000001', public.new_skill_id(), 'release-notes', null, null,
      '{"kind": "upload"}', '{"price_credits": 0, "categories": []}', null)$$,
  '42501', 'not_a_member',
  'a user cannot publish to an owner they are not a member of'
);

select throws_ok(
  $$select * from public.publish_skill(
      (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000003'),
      'c0000000-0000-0000-0000-000000000003', public.new_skill_id(), 'release-notes', null, null,
      '{"kind": "upload"}', '{"price_credits": 0, "categories": []}', null)$$,
  'P0001', 'owner_slug_required',
  'an owner publishes only once it has a slug'
);

select throws_ok(
  $$select * from pg_temp.publish('release-notes', null, null,
      pg_temp.github('sk-d1', 8001, 'e'), '{"price_credits": 0, "categories": []}', null)$$,
  '22023', 'skill_version_required',
  'a new skill needs a version'
);

insert into t_ids
select 'first', published_version_id
from pg_temp.publish('release-notes', null, null, pg_temp.github('sk-d1', 8001, 'e'),
  jsonb_build_object('price_credits', 50000, 'categories', jsonb_build_array((select skill_cat from t_cat))),
  'a');

insert into t_ids
select 'skill', id from public.skills where name = 'release-notes';

select ok(
  (select github_repository_id = 8001 and last_tree_sha = repeat('e', 40)
          and source_path = 'release-notes'
          and created_by_user_id = 'c0000000-0000-0000-0000-000000000001'
   from public.skills where id = (select value from t_ids where key = 'skill')),
  'a push creates the skill, linked to its repository with the folder''s tree SHA'
);

select ok(
  (select number = 1 and jsonb_array_length(files) = 2 and github_delivery_id = 'sk-d1'
          and status = 'approved' and tier is null
          and storage_prefix = (select value from t_ids where key = 'skill') || '/versions/' || repeat('a', 64) || '/release-notes/'
   from public.skill_versions where id = (select value from t_ids where key = 'first')),
  'version 1 records its files, push, and folder <skill>/versions/<bundle hash>/<name>/'
);

select ok(
  (select description = 'Writes release notes.'
          and search_vector @@ to_tsquery('english', 'release & note')
   from public.skills where id = (select value from t_ids where key = 'skill')),
  'the skill carries the description, searchable with its name'
);

select ok(
  (select price_credits = 50000 and settled_price_credits = 50000 and price_changed_at is null
   from public.skills where id = (select value from t_ids where key = 'skill')),
  'the first price applies to new installs and updates alike'
);

select is(
  private.skill_update_price_credits((select value from t_ids where key = 'skill')),
  50000,
  'updates pay the first price at once'
);

select is(
  (select count(*)::integer from public.skill_category_assignments
   where skill_id = (select value from t_ids where key = 'skill')),
  1,
  'the listing''s category is assigned'
);

select throws_ok(
  $$select * from pg_temp.publish('release-notes', (select value from t_ids where key = 'first'), null,
      pg_temp.github('sk-d1', 8001, 'e'),
      jsonb_build_object('price_credits', 50000, 'categories', jsonb_build_array((select service_cat from t_cat))),
      null)$$,
  '23503', 'category_outside_domain',
  'a service-only category is refused'
);

-- Listing-only updates and the 30-day price window --------------------------------

select is(
  (select published_version_id from pg_temp.publish('release-notes',
     (select value from t_ids where key = 'first'), null, pg_temp.github('sk-d1', 8001, 'f'),
     '{"price_credits": 70000, "categories": []}', null)),
  null,
  'a listing-only change makes no version'
);

select ok(
  (select price_credits = 70000 and settled_price_credits = 50000 and price_changed_at is not null
   from public.skills where id = (select value from t_ids where key = 'skill')),
  'a new price applies to new installs now, and the old one stays settled'
);

select is(
  private.skill_update_price_credits((select value from t_ids where key = 'skill')),
  50000,
  'updates keep the old price while the new one is under 30 days old'
);

select is(
  (select count(*)::integer from public.skill_category_assignments
   where skill_id = (select value from t_ids where key = 'skill')),
  0,
  'the categories are replaced'
);

-- Another change inside the window: the settled price stays.
select pg_temp.publish('release-notes', (select value from t_ids where key = 'first'), null,
  pg_temp.github('sk-d1', 8001, 'f'), '{"price_credits": 90000, "categories": []}', null);

select ok(
  (select price_credits = 90000 and settled_price_credits = 50000
   from public.skills where id = (select value from t_ids where key = 'skill')),
  'a second change within 30 days restarts the window and keeps the settled price'
);

update public.skills set price_changed_at = now() - interval '31 days'
where id = (select value from t_ids where key = 'skill');

select is(
  private.skill_update_price_credits((select value from t_ids where key = 'skill')),
  90000,
  'after 30 days, updates pay the new price'
);

select pg_temp.publish('release-notes', (select value from t_ids where key = 'first'), null,
  pg_temp.github('sk-d1', 8001, 'f'), '{"price_credits": 70000, "categories": []}', null);

select ok(
  (select price_credits = 70000 and settled_price_credits = 90000
   from public.skills where id = (select value from t_ids where key = 'skill')),
  'a change after a full window settles the price it replaces'
);

select throws_ok(
  $$select * from pg_temp.publish('release-notes', null, null,
      pg_temp.github('sk-d1', 8001, 'f'), '{"price_credits": 70000, "categories": []}', 'b')$$,
  '40001', 'skill_version_conflict',
  'a run that compared against an older version must try again'
);

insert into t_ids
select 'second', published_version_id
from pg_temp.publish('release-notes', (select value from t_ids where key = 'first'), null,
  pg_temp.github('sk-d1', 8001, '9'), '{"price_credits": 70000, "categories": []}', 'b');

select is(
  (select number from public.skill_versions where id = (select value from t_ids where key = 'second')),
  2,
  'the next version is number 2'
);

select pg_temp.publish('release-notes', (select value from t_ids where key = 'second'), null,
  pg_temp.github('sk-d1', 8001, '8'), '{"price_credits": 70000, "categories": []}', '6');

update public.skill_versions set status = 'held' where id = pg_temp.latest('skill');

select public.publish_skill(
  (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
  'c0000000-0000-0000-0000-000000000001', (select value from t_ids where key = 'skill'),
  'release-notes', pg_temp.latest('skill'), null, pg_temp.github('sk-d1', 8001, '5'),
  '{"price_credits": 70000, "categories": []}',
  pg_temp.version((select value from t_ids where key = 'skill'), 'release-notes', '5')
    || '{"status": "held", "description": "A held rewrite.", "tier": "qualifying", "change_basis_points": 3150}'::jsonb);

select ok(
  (select tier = 'qualifying' and change_basis_points = 3150
   from public.skill_versions where id = pg_temp.latest('skill')),
  'an update records its tier and how much it changed'
);

select throws_ok(
  $$select public.publish_skill(
      (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
      'c0000000-0000-0000-0000-000000000001', (select value from t_ids where key = 'skill'),
      'release-notes', pg_temp.latest('skill'), null, pg_temp.github('sk-d1', 8001, '4'),
      '{"price_credits": 70000, "categories": []}',
      pg_temp.version((select value from t_ids where key = 'skill'), 'release-notes', '4')
        || '{"tier": "free"}'::jsonb)$$,
  '23514', null,
  'a tier comes with the change it was decided on'
);

select is(
  (select description from public.skills where id = (select value from t_ids where key = 'skill')),
  'Writes release notes.',
  'a held version''s description stays out of search'
);

-- Immutable versions and storage --------------------------------------------------

select throws_ok(
  $$update public.skill_versions set skill_md_hash = repeat('0', 64)
    where id = (select value from t_ids where key = 'first')$$,
  '55000', 'skill_version_immutable',
  'a version''s content cannot change'
);

select throws_ok(
  $$update public.skill_versions set files = '[]'
    where id = (select value from t_ids where key = 'first')$$,
  '55000', 'skill_version_immutable',
  'a version''s files cannot change'
);

select lives_ok(
  $$update public.skill_versions set status = 'held'
    where id = (select value from t_ids where key = 'first')$$,
  'a version''s status can move, for validation'
);

select throws_ok(
  $$select * from public.publish_skill(
      (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
      'c0000000-0000-0000-0000-000000000001', 'var_skll_NotTheRealOne1', 'release-notes',
      pg_temp.latest('skill'), null, pg_temp.github('sk-d1', 8001, '9'),
      '{"price_credits": 70000, "categories": []}',
      pg_temp.version('var_skll_NotTheRealOne1', 'release-notes', '7'))$$,
  '40001', 'skill_version_conflict',
  'files stored under an ID the skill doesn''t have are a conflict, retried with the real ID'
);

select throws_ok(
  $$select * from public.publish_skill(
      (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
      'c0000000-0000-0000-0000-000000000001', (select value from t_ids where key = 'skill'),
      'release-notes', pg_temp.latest('skill'), null, pg_temp.github('sk-d1', 8001, '9'),
      '{"price_credits": 70000, "categories": []}',
      pg_temp.version('var_skll_SomeoneElse001', 'release-notes', '7'))$$,
  '23514', null,
  'a version''s files must be in its own skill''s folder, under its bundle hash'
);

select throws_ok(
  $$select * from public.publish_skill(
      (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
      'c0000000-0000-0000-0000-000000000001', (select value from t_ids where key = 'skill'),
      'release-notes', pg_temp.latest('skill'), null, pg_temp.github('sk-d1', 8001, '9'),
      '{"price_credits": 70000, "categories": []}',
      pg_temp.version((select value from t_ids where key = 'skill'), 'release-notes', '7')
        || '{"files": []}'::jsonb)$$,
  '23514', null,
  'a version holds at least one file'
);

select matches(public.new_skill_id(), '^var_skll_[0-9A-Za-z]{14}$', 'new_skill_id makes a skill ID');

-- N4: one skill, two repositories ---------------------------------------------------

select throws_ok(
  $$select * from pg_temp.publish('release-notes', pg_temp.latest('skill'), null,
      pg_temp.github('sk-d2', 8002, '3'), '{"price_credits": 70000, "categories": []}', 'c')$$,
  'P0001', 'skill_linked_elsewhere',
  'a second repository cannot publish a skill the first still publishes'
);

select results_eq(
  $$select * from public.deprecate_missing_skills(
      (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
      'c0000000-0000-0000-0000-000000000001', 8001, array['something-else'])$$,
  array['release-notes'],
  'a skill that left its repository is deprecated'
);

select is(
  (select count(*)::integer from public.deprecate_missing_skills(
      (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
      'c0000000-0000-0000-0000-000000000001', 8001, array['something-else'])),
  0,
  'deprecating again changes nothing'
);

select throws_ok(
  $$select * from public.deprecate_missing_skills(
      (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000002'),
      'c0000000-0000-0000-0000-000000000001', 8001, array[]::text[])$$,
  '42501', 'not_a_member',
  'only a member deprecates an owner''s skills'
);

select pg_temp.publish('release-notes', pg_temp.latest('skill'), null,
  pg_temp.github('sk-d2', 8002, '3'), '{"price_credits": 70000, "categories": []}', 'c');

select ok(
  (select github_repository_id = 8002 and deprecated_at is null
   from public.skills where id = (select value from t_ids where key = 'skill')),
  'a deprecated skill moves to the repository that publishes it now, and is alive again'
);

-- L4: an upload over a linked skill ------------------------------------------------------

select throws_ok(
  $$select * from pg_temp.publish('release-notes', pg_temp.latest('skill'), null,
      '{"kind": "upload"}', '{"price_credits": 0, "categories": []}', 'd')$$,
  'P0001', 'skill_linked_to_repository',
  'an upload cannot update a skill a repository publishes'
);

select is(
  public.disconnect_skill_repository((select value from t_ids where key = 'skill'),
    'c0000000-0000-0000-0000-000000000001'),
  true,
  'the owner hands the skill back to the dashboard'
);

select ok(
  (select github_repository_id is null and last_tree_sha is null and source_path is null
   from public.skills where id = (select value from t_ids where key = 'skill')),
  'a disconnected skill has no repository'
);

select throws_ok(
  $$select public.disconnect_skill_repository((select value from t_ids where key = 'skill'),
      'c0000000-0000-0000-0000-000000000002')$$,
  '42501', 'not_a_member',
  'only a member disconnects a skill'
);

-- L3: a repository asks to take over an uploaded skill ----------------------------------

select throws_ok(
  $$select * from pg_temp.publish('release-notes', pg_temp.latest('skill'), null,
      pg_temp.github('sk-d1', 8001, '4'), '{"price_credits": 0, "categories": []}', 'e')$$,
  'P0001', 'skill_link_required',
  'a push cannot update a dashboard skill without the owner''s approval'
);

insert into t_ids
select 'request', public.request_skill_link(
  (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
  'release-notes', 'sk-d1')::text;

select is(
  public.request_skill_link(
    (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
    'release-notes', 'sk-d3')::text,
  (select value from t_ids where key = 'request'),
  'a later push from the same repository moves the pending request to itself'
);

select is(
  (select github_delivery_id from public.skill_link_requests
   where id = (select value::bigint from t_ids where key = 'request')),
  'sk-d3',
  'the request names the latest push that asked'
);

select throws_ok(
  $$select public.request_skill_link(
      (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000002'),
      'release-notes', 'sk-d1')$$,
  'P0002', 'skill_not_found',
  'another owner''s push cannot ask for Ada''s skill'
);

select throws_ok(
  $$select public.approve_skill_link((select value::bigint from t_ids where key = 'request'),
      'c0000000-0000-0000-0000-000000000002')$$,
  '42501', 'not_a_member',
  'only a member approves a link'
);

-- The repository's pushes have finished, so approving can send the latest round again.
select * from public.claim_github_delivery('sk-d1', 300);
select public.finish_github_delivery('sk-d1', 'done', 'accepted', 'c0000000-0000-0000-0000-000000000001', null);
select * from public.claim_github_delivery('sk-d3', 300);
select public.finish_github_delivery('sk-d3', 'done', 'accepted', 'c0000000-0000-0000-0000-000000000001', null);

select is(
  public.approve_skill_link((select value::bigint from t_ids where key = 'request'),
    'c0000000-0000-0000-0000-000000000001'),
  'sk-d3',
  'approving links the skill and reopens the repository''s latest push'
);

select ok(
  (select github_repository_id = 8001 from public.skills where id = (select value from t_ids where key = 'skill'))
  and (select status = 'approved' and decided_by_user_id = 'c0000000-0000-0000-0000-000000000001'
       from public.skill_link_requests where id = (select value::bigint from t_ids where key = 'request'))
  and (select status = 'pending' from public.github_deliveries where id = 'sk-d3'),
  'the skill is linked to the push''s repository, the request approved, and the push pending again'
);

select throws_ok(
  $$select public.approve_skill_link((select value::bigint from t_ids where key = 'request'),
      'c0000000-0000-0000-0000-000000000001')$$,
  'P0002', 'link_request_not_found',
  'an answered request cannot be approved again'
);

select lives_ok(
  $$select * from pg_temp.publish('release-notes', pg_temp.latest('skill'), null,
      pg_temp.github('sk-d3', 8001, '4'), '{"price_credits": 0, "categories": []}', 'e')$$,
  'once approved, the repository''s copy publishes as the next version'
);

-- A declined request.
select public.disconnect_skill_repository((select value from t_ids where key = 'skill'),
  'c0000000-0000-0000-0000-000000000001');

insert into t_ids
select 'declined', public.request_skill_link(
  (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
  'release-notes', 'sk-d2')::text;

select is(
  public.decline_skill_link((select value::bigint from t_ids where key = 'declined'),
    'c0000000-0000-0000-0000-000000000001'),
  true,
  'the owner declines a request'
);

select ok(
  (select github_repository_id is null from public.skills where id = (select value from t_ids where key = 'skill'))
  and (select status = 'declined' from public.skill_link_requests
       where id = (select value::bigint from t_ids where key = 'declined')),
  'a declined request leaves the skill on the dashboard'
);

-- Approving while the repository's latest push still waits, as the second of
-- an Approve all does: that push runs with the link, and no older one reopens.
insert into t_ids
select 'waiting', public.request_skill_link(
  (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
  'release-notes', 'sk-d3')::text;

select is(
  public.approve_skill_link((select value::bigint from t_ids where key = 'waiting'),
    'c0000000-0000-0000-0000-000000000001'),
  null,
  'approving while the latest push waits reopens nothing'
);

select ok(
  (select status = 'pending' from public.github_deliveries where id = 'sk-d3')
  and (select status = 'done' from public.github_deliveries where id = 'sk-d1'),
  'the waiting push stays queued, and the older push stays finished'
);

select public.disconnect_skill_repository((select value from t_ids where key = 'skill'),
  'c0000000-0000-0000-0000-000000000001');

-- Successors ------------------------------------------------------------------------------

insert into t_ids
select 'successor', published_skill_id
from pg_temp.publish('changelog-writer', null, (select value from t_ids where key = 'skill'),
  '{"kind": "upload"}', '{"price_credits": 0, "categories": []}', 'f');

select ok(
  (select deprecated_at is not null and successor_skill_id = (select value from t_ids where key = 'successor')
   from public.skills where id = (select value from t_ids where key = 'skill')),
  'a renamed skill is deprecated and points to its successor'
);

select ok(
  (select last_tree_sha is null and github_repository_id is null
   from public.skills where id = (select value from t_ids where key = 'successor')),
  'an uploaded skill has no repository and no tree SHA'
);

select throws_ok(
  $$select * from pg_temp.publish('another-name', null, (select value from t_ids where key = 'skill'),
      '{"kind": "upload"}', '{"price_credits": 0, "categories": []}', '1')$$,
  '22023', 'predecessor_invalid',
  'a skill that already has a successor cannot get another'
);

select throws_ok(
  $$select * from public.publish_skill(
      (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000002'),
      'c0000000-0000-0000-0000-000000000002', 'var_skll_StolenStolen01', 'stolen', null,
      (select value from t_ids where key = 'successor'),
      '{"kind": "upload"}', '{"price_credits": 0, "categories": []}',
      pg_temp.version('var_skll_StolenStolen01', 'stolen', '2'))$$,
  '22023', 'predecessor_invalid',
  'another owner''s skill cannot be named as a predecessor'
);

select ok(
  (select deprecated_at is null from public.skills where id = (select value from t_ids where key = 'successor')),
  'the failed claim left the other owner''s skill alone'
);

-- Retiring a skill, and the slug lock ---------------------------------------------------

-- changelog-writer is live on the dashboard here. Linked to a repository,
-- it's retired by deleting its folder instead.
update public.skills set github_repository_id = 7001
where id = (select value from t_ids where key = 'successor');

select throws_ok(
  $$select public.deprecate_skill((select value from t_ids where key = 'successor'),
      'c0000000-0000-0000-0000-000000000001')$$,
  '55000', 'skill_linked_to_repository',
  'a repository skill can''t be retired from the dashboard'
);

select public.disconnect_skill_repository((select value from t_ids where key = 'successor'),
  'c0000000-0000-0000-0000-000000000001');

select throws_ok(
  $$select public.deprecate_skill((select value from t_ids where key = 'successor'),
      'c0000000-0000-0000-0000-000000000002')$$,
  '42501', 'not_a_member',
  'only a member retires a skill'
);

select is(
  public.deprecate_skill((select value from t_ids where key = 'successor'),
    'c0000000-0000-0000-0000-000000000001'),
  true,
  'a member retires a dashboard skill'
);

select ok(
  (select deprecated_at is not null from public.skills where id = (select value from t_ids where key = 'successor')),
  'the retired skill is deprecated'
);

select throws_ok(
  $$update public.owners set slug = 'ada-renamed'
    where id = (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001')$$,
  '23514', 'owner_slug_locked',
  'an owner''s slug locks once it has a skill, deprecated or not'
);

-- Who reads what -------------------------------------------------------------------------

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c0000000-0000-0000-0000-000000000002","role":"authenticated"}', true);

select is((select count(*)::integer from public.skills), 0,
  'another owner''s member sees none of Ada''s skills');
select is((select count(*)::integer from public.skill_versions), 0,
  'nor their versions');

select set_config('request.jwt.claims',
  '{"sub":"c0000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

select is((select count(*)::integer from public.skills), 2,
  'a member sees their owner''s skills');
select ok((select count(*) from public.skill_link_requests) = 3,
  'and their link requests');

select throws_ok(
  $$insert into public.skills (owner_id, name, created_by_user_id)
    values ((select owner_id from public.members limit 1), 'sneaky', 'c0000000-0000-0000-0000-000000000001')$$,
  '42501', null,
  'a member cannot write a skill from the browser'
);

reset role;

-- The connect-time scan ------------------------------------------------------------------

-- Connecting found release-notes in ada/scanned. The scan is a finished
-- push, so the retry job never publishes it on its own.
select is(
  public.record_github_scan(6001, 8009, 'ada/scanned', repeat('e', 40), 'refs/heads/main',
    90001, 'ada', 'c0000000-0000-0000-0000-000000000001'),
  'scan-6001-8009-' || repeat('e', 40),
  'a scan is recorded under its installation, repository, and commit'
);

select ok(
  (select status = 'done' and outcome = 'accepted' and completed_at is not null
   from public.github_deliveries where id = 'scan-6001-8009-' || repeat('e', 40)),
  'and is finished from the start, so nothing publishes until the owner approves'
);

select is(
  public.record_github_scan(6001, 8009, 'ada/scanned', repeat('e', 40), 'refs/heads/main',
    90001, 'ada', 'c0000000-0000-0000-0000-000000000001'),
  'scan-6001-8009-' || repeat('e', 40),
  'scanning the same commit again records nothing new'
);

select is(
  public.record_github_scan(9999, 8009, 'ada/scanned', repeat('e', 40), 'refs/heads/main',
    90001, 'ada', 'c0000000-0000-0000-0000-000000000001'),
  null,
  'an installation that isn''t connected records nothing'
);

insert into t_ids
select 'scan_request', public.request_skill_link(
  (select owner_id from t_owner where user_id = 'c0000000-0000-0000-0000-000000000001'),
  'release-notes', 'scan-6001-8009-' || repeat('e', 40))::text;

select is(
  public.approve_skill_link((select value::bigint from t_ids where key = 'scan_request'),
    'c0000000-0000-0000-0000-000000000001'),
  'scan-6001-8009-' || repeat('e', 40),
  'approving the scan''s request reopens the scan, to publish the repository''s copy'
);

select is(
  (select status from public.github_deliveries where id = 'scan-6001-8009-' || repeat('e', 40)),
  'pending',
  'the reopened scan waits to be processed like a push'
);

select * from finish();
rollback;
