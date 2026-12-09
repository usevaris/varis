-- supabase/tests/skill_ledger_test.sql
--
-- Installing skills and charging for them: the install charge and earning,
-- retries, own skills, spend limits and the balance, update tiers across the
-- versions skipped, consent, the 30-day update price, renames, all-or-none
-- installs for several agents, manual reversals, the ledger's shape rules,
-- payouts, and who can call or read what.

begin;

-- Recount when you add or remove a test:
--   grep -cE '^select (has_|col_|is\(|isnt\(|ok\(|matches\(|throws_ok\(|lives_ok\(|results_eq\()' skill_ledger_test.sql
select plan(63);

-- Fixtures ------------------------------------------------------------------

-- Ada sells skills; Grace buys them; Brook has no money.
insert into auth.users (id, email) values
  ('d0000000-0000-0000-0000-000000000001', 'ada@example.test'),
  ('d0000000-0000-0000-0000-000000000002', 'grace@example.test'),
  ('d0000000-0000-0000-0000-000000000003', 'brook@example.test');

create temporary table t_owner on commit drop as
select m.user_id, m.owner_id from public.members as m
where m.user_id in ('d0000000-0000-0000-0000-000000000001',
                    'd0000000-0000-0000-0000-000000000002',
                    'd0000000-0000-0000-0000-000000000003');

create function pg_temp.owner_of(arg_user text) returns text language sql as $$
  select owner_id from t_owner where user_id = arg_user::uuid;
$$;

create temporary table t_ids (key text primary key, value text) on commit drop;

create function pg_temp.add_balance(arg_user text, arg_credits integer) returns void language sql as $$
  insert into public.transactions (owner_id, transaction_type, credits, status, external_reference, completed_at)
  values (pg_temp.owner_of(arg_user), 'topup', arg_credits, 'settled', 'pi_' || md5(random()::text), now());
$$;

-- Grace tops up $200: 2,000,000 credits.
insert into public.transactions (owner_id, transaction_type, credits, status, external_reference, completed_at)
values (pg_temp.owner_of('d0000000-0000-0000-0000-000000000002'), 'topup', 2000000, 'settled', 'pi_skill_ledger_1', now());

-- Grace's agents, all added by Grace; one with a $0.10 per-call limit; one
-- revoked. Brook's agent, and one of Ada's own.
insert into public.agents (id, owner_id, name, created_by_user_id, per_call_credit_limit, revoked_at)
values
  ('var_agnt_graceagent0001', pg_temp.owner_of('d0000000-0000-0000-0000-000000000002'), 'Grace one', 'd0000000-0000-0000-0000-000000000002', null, null),
  ('var_agnt_graceagent0002', pg_temp.owner_of('d0000000-0000-0000-0000-000000000002'), 'Grace two', 'd0000000-0000-0000-0000-000000000002', null, null),
  ('var_agnt_graceagent0003', pg_temp.owner_of('d0000000-0000-0000-0000-000000000002'), 'Grace three', 'd0000000-0000-0000-0000-000000000002', null, null),
  ('var_agnt_graceagent0004', pg_temp.owner_of('d0000000-0000-0000-0000-000000000002'), 'Grace four', 'd0000000-0000-0000-0000-000000000002', null, null),
  ('var_agnt_gracelimited01', pg_temp.owner_of('d0000000-0000-0000-0000-000000000002'), 'Grace limited', 'd0000000-0000-0000-0000-000000000002', 1000, null),
  ('var_agnt_gracerevoked01', pg_temp.owner_of('d0000000-0000-0000-0000-000000000002'), 'Grace revoked', 'd0000000-0000-0000-0000-000000000002', null, now()),
  ('var_agnt_brookagent0001', pg_temp.owner_of('d0000000-0000-0000-0000-000000000003'), 'Brook one', 'd0000000-0000-0000-0000-000000000003', null, null),
  ('var_agnt_adaagent000001', pg_temp.owner_of('d0000000-0000-0000-0000-000000000001'), 'Ada one', 'd0000000-0000-0000-0000-000000000001', null, null);

-- Ada's skills: notes at $5 (50,000 credits), renamed (notes' successor
-- later), draft (no approved version), and gone (deprecated).
insert into public.skills (id, owner_id, name, created_by_user_id, description, price_credits, settled_price_credits, deprecated_at)
select v.id, pg_temp.owner_of('d0000000-0000-0000-0000-000000000001'), v.name,
  'd0000000-0000-0000-0000-000000000001', 'A skill.', v.price, v.price, v.deprecated_at
from (values
  ('var_skll_notes000000001', 'notes', 50000, null::timestamptz),
  ('var_skll_renamed0000001', 'renamed-notes', 50000, null),
  ('var_skll_draft000000001', 'draft', 50000, null),
  ('var_skll_gone0000000001', 'gone', 50000, now())
) as v(id, name, price, deprecated_at);

-- add_version(skill, number, tier, status): a version with a made-up hash.
create function pg_temp.add_version(arg_skill text, arg_number integer, arg_tier text, arg_status text)
returns text language sql as $$
  insert into public.skill_versions (
    skill_id, number, bundle_hash, storage_prefix, files, skill_md_hash, status, tier,
    change_basis_points, created_by_user_id
  )
  select arg_skill, arg_number, h, arg_skill || '/versions/' || h || '/x/',
    '[{"path": "SKILL.md", "blob_sha": "a", "size": 10, "executable": false}]', repeat('d', 64),
    arg_status, arg_tier, case when arg_tier is null then null else 100 end,
    'd0000000-0000-0000-0000-000000000001'
  from (select md5(arg_skill || arg_number) || md5(arg_number || arg_skill) as h) as hash
  returning id;
$$;

select pg_temp.add_version('var_skll_notes000000001', 1, null, 'approved');
select pg_temp.add_version('var_skll_renamed0000001', 1, null, 'approved');
select pg_temp.add_version('var_skll_draft000000001', 1, null, 'held');
select pg_temp.add_version('var_skll_gone0000000001', 1, null, 'approved');

create function pg_temp.install(arg_agent text, arg_skill text)
returns table (fingerprint text, skill_version_id text, charged_credits integer, installed boolean)
language sql as $$
  -- get_skill's call: the agent alone, no member.
  select i.fingerprint, i.skill_version_id, i.charged_credits, i.installed
  from public.install_skill((select owner_id from public.agents where id = arg_agent), arg_skill, array[arg_agent]) as i;
$$;

create function pg_temp.deliver(arg_agent text, arg_fingerprint text, arg_accept boolean default null)
returns table (status text, fingerprint text, skill_version_id text, tier text, charged_credits integer, problem text, shortfall_credits integer, replaced_skill_id text)
language sql as $$ select * from public.deliver_skill_update(arg_agent, arg_fingerprint, arg_accept); $$;

-- An install's money rows: each paid delivery's charge, and the earning
-- that points to it.
create function pg_temp.sale_rows(arg_fingerprint text) returns setof public.transactions language sql as $$
  select t.*
  from public.skill_version_installs as svi
  join public.transactions as t
    on t.id = svi.transaction_id
    or (t.parent_transaction_id = svi.transaction_id and t.transaction_type = 'skill_earning')
  where svi.fingerprint = arg_fingerprint;
$$;

create function pg_temp.available(arg_user text) returns bigint language sql as $$
  select available_credits from public.balances where owner_id = pg_temp.owner_of(arg_user);
$$;

-- Installing ---------------------------------------------------------------------

insert into t_ids select 'g1', fingerprint from pg_temp.install('var_agnt_graceagent0001', 'var_skll_notes000000001');

select ok(
  (select value ~ '^var_fgpt_[0-9A-Za-z]{14}$' from t_ids where key = 'g1'),
  'an install is keyed by a fingerprint'
);

select results_eq(
  $$select transaction_type, owner_id, credits, gross_credits, fee_credits, status, acting_agent_id
    from pg_temp.sale_rows((select value from t_ids where key = 'g1'))
    order by transaction_type$$,
  $$values
    ('skill_charge', pg_temp.owner_of('d0000000-0000-0000-0000-000000000002'), -51250, 51250, 1250, 'settled', 'var_agnt_graceagent0001'),
    ('skill_earning', pg_temp.owner_of('d0000000-0000-0000-0000-000000000001'), 45000, 50000, 5000, 'settled', null::text)$$,
  'an install charges the price plus 2.5%, naming the agent, and pays the seller the price less 10%, both settled'
);

select ok(
  (select e.parent_transaction_id = svi.transaction_id
   from public.skill_version_installs as svi
   join public.transactions as e on e.parent_transaction_id = svi.transaction_id and e.transaction_type = 'skill_earning'
   where svi.fingerprint = (select value from t_ids where key = 'g1')),
  'the install''s first delivery points to the charge, and the earning points to the charge'
);

select is(pg_temp.available('d0000000-0000-0000-0000-000000000002'), 1948750::bigint,
  'the buyer''s balance drops by the charge');

select is(
  (select available_earnings from public.balances where owner_id = pg_temp.owner_of('d0000000-0000-0000-0000-000000000001')),
  45000::bigint,
  'the seller''s earnings rise by the earning'
);

select results_eq(
  $$select v.number from public.skill_version_installs as iv
    join public.skill_versions as v on v.id = iv.skill_version_id
    where iv.fingerprint = (select value from t_ids where key = 'g1')$$,
  $$values (1)$$,
  'the install records the version delivered'
);

select results_eq(
  $$select fingerprint = (select value from t_ids where key = 'g1'), charged_credits, installed
    from pg_temp.install('var_agnt_graceagent0001', 'var_skll_notes000000001')$$,
  $$values (true, 0, false)$$,
  'installing again hands back the same install, uncharged'
);

select is(
  (select count(*) from pg_temp.sale_rows((select value from t_ids where key = 'g1'))),
  2::bigint,
  'and writes no money row'
);

-- Ada's own agent pays for Ada's skill: fees still apply.
select pg_temp.add_balance('d0000000-0000-0000-0000-000000000001', 100000);

select results_eq(
  $$select charged_credits, installed from pg_temp.install('var_agnt_adaagent000001', 'var_skll_notes000000001')$$,
  $$values (51250, true)$$,
  'an owner''s own agent pays for its owner''s skill'
);

select results_eq(
  $$select t.transaction_type, t.owner_id = pg_temp.owner_of('d0000000-0000-0000-0000-000000000001')
    from public.skill_installs as si, pg_temp.sale_rows(si.fingerprint) as t
    where si.agent_id = 'var_agnt_adaagent000001'
    order by t.transaction_type$$,
  $$values ('skill_charge', true), ('skill_earning', true)$$,
  'a self-purchase is the charge and earning on the same owner'
);

select throws_ok(
  $$select * from pg_temp.install('var_agnt_gracelimited01', 'var_skll_notes000000001')$$,
  '22023', 'per_call_limit_exceeded',
  'an install over the agent''s per-call limit is refused'
);

select throws_ok(
  $$select * from pg_temp.install('var_agnt_brookagent0001', 'var_skll_notes000000001')$$,
  '22023', 'insufficient_funds',
  'an install the balance can''t cover is refused'
);

select is(
  (select count(*) from public.skill_installs where agent_id in ('var_agnt_gracelimited01', 'var_agnt_brookagent0001')),
  0::bigint,
  'and a refused install leaves nothing behind'
);

select throws_ok(
  $$select * from pg_temp.install('var_agnt_graceagent0001', 'var_skll_gone0000000001')$$,
  '22023', 'skill_deprecated',
  'a deprecated skill takes no new installs'
);

select throws_ok(
  $$select * from pg_temp.install('var_agnt_graceagent0001', 'var_skll_draft000000001')$$,
  '22023', 'skill_unavailable',
  'a skill with no approved version can''t be installed'
);

select throws_ok(
  $$select * from pg_temp.install('var_agnt_gracerevoked01', 'var_skll_notes000000001')$$,
  '42501', 'agent_not_eligible',
  'a revoked agent can''t install'
);

-- Updating -----------------------------------------------------------------------

select results_eq(
  $$select status, charged_credits from pg_temp.deliver('var_agnt_graceagent0001', (select value from t_ids where key = 'g1'))$$,
  $$values ('up_to_date', 0)$$,
  'an install on the latest version is up to date'
);

select pg_temp.add_version('var_skll_notes000000001', 2, 'free', 'approved');

select results_eq(
  $$select status, tier, charged_credits from pg_temp.deliver('var_agnt_graceagent0001', (select value from t_ids where key = 'g1'))$$,
  $$values ('updated', 'free', 0)$$,
  'a free update delivers and charges nothing'
);

select is(
  (select count(*) from pg_temp.sale_rows((select value from t_ids where key = 'g1'))),
  2::bigint,
  'a free update writes no money row'
);

select pg_temp.add_version('var_skll_notes000000001', 3, 'qualifying', 'approved');

select results_eq(
  $$select status, tier, charged_credits from pg_temp.deliver('var_agnt_graceagent0001', (select value from t_ids where key = 'g1'))$$,
  $$values ('updated', 'qualifying', 5125)$$,
  'a qualifying update charges 10% of the price, plus the buyer fee'
);

select results_eq(
  $$select t.transaction_type, t.credits, v.number
    from public.skill_version_installs as svi
    join public.skill_versions as v on v.id = svi.skill_version_id
    join public.transactions as t
      on t.id = svi.transaction_id
      or (t.parent_transaction_id = svi.transaction_id and t.transaction_type = 'skill_earning')
    where svi.fingerprint = (select value from t_ids where key = 'g1') and v.number = 3
    order by t.transaction_type$$,
  $$values ('skill_charge', -5125, 3), ('skill_earning', 4500, 3)$$,
  'an update''s delivery row points to its charge, and the earning to the charge'
);

-- Consent.
update public.owners set allow_qualifying_update = 'never'
where id = pg_temp.owner_of('d0000000-0000-0000-0000-000000000002');
select pg_temp.add_version('var_skll_notes000000001', 4, 'qualifying', 'approved');

select results_eq(
  $$select d.status, d.problem, v.number
    from pg_temp.deliver('var_agnt_graceagent0001', (select value from t_ids where key = 'g1')) as d
    join public.skill_versions as v on v.id = d.skill_version_id$$,
  $$values ('declined', 'owner_never_accepts', 3)$$,
  'under Never accept, a paid update is declined and the last paid version stays'
);

update public.owners set allow_qualifying_update = 'agent_decides'
where id = pg_temp.owner_of('d0000000-0000-0000-0000-000000000002');

select results_eq(
  $$select status, problem from pg_temp.deliver('var_agnt_graceagent0001', (select value from t_ids where key = 'g1'))$$,
  $$values ('declined', 'needs_acceptance')$$,
  'under agent_decides, a missing flag declines'
);

select results_eq(
  $$select status, charged_credits from pg_temp.deliver('var_agnt_graceagent0001', (select value from t_ids where key = 'g1'), true)$$,
  $$values ('updated', 5125)$$,
  'under agent_decides, the flag accepts'
);

update public.owners set allow_qualifying_update = 'always'
where id = pg_temp.owner_of('d0000000-0000-0000-0000-000000000002');

-- One charge at the highest tier skipped; held versions don't count.
select pg_temp.add_version('var_skll_notes000000001', 5, 'overhaul', 'approved');
select pg_temp.add_version('var_skll_notes000000001', 6, 'free', 'approved');

select results_eq(
  $$select tier, charged_credits from pg_temp.deliver('var_agnt_graceagent0001', (select value from t_ids where key = 'g1'))$$,
  $$values ('overhaul', 10250)$$,
  'skipping versions charges once, at the highest tier among them: 20% for an overhaul'
);

select pg_temp.add_version('var_skll_notes000000001', 7, 'qualifying', 'held');
select pg_temp.add_version('var_skll_notes000000001', 8, 'free', 'approved');

select results_eq(
  $$select tier, charged_credits from pg_temp.deliver('var_agnt_graceagent0001', (select value from t_ids where key = 'g1'))$$,
  $$values ('free', 0)$$,
  'a held version in the range isn''t charged for'
);

-- The 30-day window: a new price reaches updates only after 30 days.
update public.skills set price_credits = 100000, price_changed_at = now()
where id = 'var_skll_notes000000001';
select pg_temp.add_version('var_skll_notes000000001', 9, 'qualifying', 'approved');

select results_eq(
  $$select charged_credits from pg_temp.deliver('var_agnt_graceagent0001', (select value from t_ids where key = 'g1'))$$,
  $$values (5125)$$,
  'an update within 30 days of a price change pays the settled price'
);

-- Paying.
update public.agents set daily_credit_limit = 60000 where id = 'var_agnt_graceagent0001';
select pg_temp.add_version('var_skll_notes000000001', 10, 'overhaul', 'approved');

select results_eq(
  $$select d.status, d.problem, v.number
    from pg_temp.deliver('var_agnt_graceagent0001', (select value from t_ids where key = 'g1')) as d
    join public.skill_versions as v on v.id = d.skill_version_id$$,
  $$values ('unpaid', 'daily_limit_exceeded', 9)$$,
  'skill charges count toward the daily limit; an update past it isn''t delivered'
);

update public.agents set daily_credit_limit = null where id = 'var_agnt_graceagent0001';

select throws_ok(
  $$select * from pg_temp.deliver('var_agnt_graceagent0002', (select value from t_ids where key = 'g1'))$$,
  '42501', 'fingerprint_mismatch',
  'an agent can''t update another agent''s install'
);

select throws_ok(
  $$select * from pg_temp.deliver('var_agnt_graceagent0001', 'var_fgpt_00000000000000')$$,
  'P0002', 'install_not_found',
  'an unknown fingerprint is not found'
);

-- Renames ------------------------------------------------------------------------

-- Grace's second agent installs both notes and renamed-notes first.
insert into t_ids select 'g2', fingerprint from pg_temp.install('var_agnt_graceagent0002', 'var_skll_notes000000001');
insert into t_ids select 'g2r', fingerprint from pg_temp.install('var_agnt_graceagent0002', 'var_skll_renamed0000001');

update public.skills set deprecated_at = now(), successor_skill_id = 'var_skll_renamed0000001'
where id = 'var_skll_notes000000001';

select results_eq(
  $$select d.status, d.fingerprint = (select value from t_ids where key = 'g1'), d.charged_credits, d.replaced_skill_id
    from pg_temp.deliver('var_agnt_graceagent0001', (select value from t_ids where key = 'g1')) as d$$,
  $$values ('updated', true, 0, 'var_skll_notes000000001')$$,
  'an install moves to the successor for free, keeping its fingerprint and naming the skill it replaced'
);

select is(
  (select skill_id from public.skill_installs where fingerprint = (select value from t_ids where key = 'g1')),
  'var_skll_renamed0000001',
  'and now belongs to the successor'
);

select results_eq(
  $$select d.status, d.fingerprint = (select value from t_ids where key = 'g2r')
    from pg_temp.deliver('var_agnt_graceagent0002', (select value from t_ids where key = 'g2')) as d$$,
  $$values ('up_to_date', true)$$,
  'when the agent already has the successor, that install answers'
);

select ok(
  (select closed_at is not null from public.skill_installs where fingerprint = (select value from t_ids where key = 'g2')),
  'and the old install is closed'
);

-- Several agents at once ------------------------------------------------------

select throws_ok(
  $$select * from public.install_skill(pg_temp.owner_of('d0000000-0000-0000-0000-000000000002'),
      'var_skll_renamed0000001', array['var_agnt_graceagent0003', 'var_agnt_brookagent0001'],
      'd0000000-0000-0000-0000-000000000002')$$,
  '42501', 'agent_not_eligible',
  'a member can only install on their own agents'
);

update public.skills set price_credits = 1000000, settled_price_credits = 1000000
where id = 'var_skll_renamed0000001';

select throws_ok(
  $$select * from public.install_skill(pg_temp.owner_of('d0000000-0000-0000-0000-000000000002'),
      'var_skll_renamed0000001', array['var_agnt_graceagent0003', 'var_agnt_graceagent0004'],
      'd0000000-0000-0000-0000-000000000002')$$,
  '22023', 'insufficient_funds',
  'a set the balance can''t cover is refused whole'
);

select is(
  (select count(*) from public.skill_installs where agent_id in ('var_agnt_graceagent0003', 'var_agnt_graceagent0004')),
  0::bigint,
  'so none of it is installed'
);

update public.skills set price_credits = 10000, settled_price_credits = 10000
where id = 'var_skll_renamed0000001';

select results_eq(
  $$select agent_id, charged_credits, installed
    from public.install_skill(pg_temp.owner_of('d0000000-0000-0000-0000-000000000002'),
      'var_skll_renamed0000001', array['var_agnt_graceagent0004', 'var_agnt_graceagent0003', 'var_agnt_graceagent0002'],
      'd0000000-0000-0000-0000-000000000002')$$,
  $$values ('var_agnt_graceagent0002', 0, false),
           ('var_agnt_graceagent0003', 10250, true),
           ('var_agnt_graceagent0004', 10250, true)$$,
  'a set installs on each agent that lacks the skill, and hands back the one that has it'
);

select ok(
  (select bool_and(created_by_user_id = 'd0000000-0000-0000-0000-000000000002')
   from public.skill_installs where agent_id in ('var_agnt_graceagent0003', 'var_agnt_graceagent0004')),
  'those installs record the member who made them'
);

-- Reversals ----------------------------------------------------------------------

insert into t_ids
select 'charge', transaction_id from public.skill_version_installs
where fingerprint = (select value from t_ids where key = 'g1')
order by delivered_at
limit 1;

select is(
  (select count(*) from public.reverse_charge((select value from t_ids where key = 'charge'), 'Refund requested')),
  2::bigint,
  'reversing a skill charge reverses its earning too'
);

select results_eq(
  $$with sale as (
      select id from public.transactions
      where id = (select value from t_ids where key = 'charge')
         or (parent_transaction_id = (select value from t_ids where key = 'charge')
             and transaction_type = 'skill_earning')
    )
    select sum(t.credits) from public.transactions as t
    where t.id in (select id from sale)
       or (t.transaction_type = 'reversal' and t.parent_transaction_id in (select id from sale))$$,
  $$values (0::bigint)$$,
  'the charge, its earning, and their reversals net to zero'
);

select throws_ok(
  $$select * from public.reverse_charge((select value from t_ids where key = 'charge'), 'Again')$$,
  '23505', null,
  'a skill charge is reversed once'
);

-- The skill behind a ledger row -----------------------------------------------------

update public.owners set slug = 'ada-ledger'
where id = pg_temp.owner_of('d0000000-0000-0000-0000-000000000001');

insert into t_ids
select 'earning', id from public.transactions
where parent_transaction_id = (select value from t_ids where key = 'charge')
  and transaction_type = 'skill_earning';

-- Every row of the reversed sale: the charge, its earning, and both reversals.
create function pg_temp.sale_ids() returns text[] language sql as $$
  select array_agg(t.id) from public.transactions as t
  where t.id in (select value from t_ids where key in ('charge', 'earning'))
     or (t.transaction_type = 'reversal'
         and t.parent_transaction_id in (select value from t_ids where key in ('charge', 'earning')));
$$;

select results_eq(
  $$select t.transaction_type, ts.skill_name, ts.skill_handle, ts.version_number
    from public.transaction_skills(pg_temp.sale_ids(), 'd0000000-0000-0000-0000-000000000002') as ts
    join public.transactions as t on t.id = ts.transaction_id
    order by t.transaction_type$$,
  $$values ('reversal', 'notes', 'ada-ledger/notes', 1), ('skill_charge', 'notes', 'ada-ledger/notes', 1)$$,
  'the buyer sees the skill behind their charge and its refund'
);

select results_eq(
  $$select t.transaction_type, ts.skill_name, ts.skill_handle, ts.version_number
    from public.transaction_skills(pg_temp.sale_ids(), 'd0000000-0000-0000-0000-000000000001') as ts
    join public.transactions as t on t.id = ts.transaction_id
    order by t.transaction_type$$,
  $$values ('reversal', 'notes', 'ada-ledger/notes', 1), ('skill_earning', 'notes', 'ada-ledger/notes', 1)$$,
  'the seller sees the skill behind their earning and its reversal'
);

select is(
  (select count(*) from public.transaction_skills(pg_temp.sale_ids(), 'd0000000-0000-0000-0000-000000000003')),
  0::bigint,
  'someone in neither owner sees none of it'
);

select is(
  (select count(*) from public.transaction_skills(
    array(select id from public.transactions where transaction_type = 'topup'),
    'd0000000-0000-0000-0000-000000000002')),
  0::bigint,
  'rows that aren''t about a skill are left out'
);

-- The ledger's rules ---------------------------------------------------------------

select throws_ok(
  $$insert into public.transactions (owner_id, transaction_type, credits, gross_credits, fee_credits, status, completed_at)
    values (pg_temp.owner_of('d0000000-0000-0000-0000-000000000002'), 'skill_charge', -1025, 1025, 25, 'settled', now())$$,
  '23514', null,
  'a skill charge must name the agent that spent it'
);

select throws_ok(
  $$insert into public.transactions (owner_id, transaction_type, credits, gross_credits, fee_credits, status, completed_at)
    values (pg_temp.owner_of('d0000000-0000-0000-0000-000000000001'), 'skill_earning', 900, 1000, 100, 'settled', now())$$,
  '23514', null,
  'a skill earning must point to the charge that paid it'
);

select throws_ok(
  $$insert into public.transactions (owner_id, transaction_type, credits, status, external_reference, acting_agent_id, completed_at)
    values (pg_temp.owner_of('d0000000-0000-0000-0000-000000000002'), 'topup', 100, 'settled', 'pi_x',
      'var_agnt_graceagent0001', now())$$,
  '23514', null,
  'only spending rows name an agent'
);

select ok(
  (select credits > 0 from private.transferable_credits(now() + interval '1 day',
     pg_temp.owner_of('d0000000-0000-0000-0000-000000000001'))),
  'skill earnings are transferable to the seller once old enough'
);

select ok(
  (select count(*) > 0 from private.settled_unreversed_spend() as sp
   where sp.owner_id = pg_temp.owner_of('d0000000-0000-0000-0000-000000000002') and sp.invocation_id is null),
  'skill charges count as spend in the admin figures'
);

-- Seller stats ------------------------------------------------------------------------

create function pg_temp.ada_notes() returns text language sql as $$
  select fingerprint from public.skill_installs
  where agent_id = 'var_agnt_adaagent000001' and closed_at is null;
$$;

select throws_ok(
  $$select * from public.skill_install_stats(pg_temp.owner_of('d0000000-0000-0000-0000-000000000001'),
      'd0000000-0000-0000-0000-000000000002')$$,
  '42501', 'not_a_member',
  'only the seller''s members see its stats'
);

-- notes was installed by Grace's two agents and Ada's own; Grace's first
-- moved to the successor and her second closed, so one is left, Ada's.
select results_eq(
  $$select sum(installs), sum(installs) filter (where self_initiated), sum(installs + updates - departures)
    from public.skill_install_stats(pg_temp.owner_of('d0000000-0000-0000-0000-000000000001'),
      'd0000000-0000-0000-0000-000000000001', 'var_skll_notes000000001')$$,
  $$values (3::numeric, 1::numeric, 1::numeric)$$,
  'stats count installs, split self-purchases out, and net arrivals against departures per version'
);

select is(
  (select sum(earned_credits)::bigint from public.skill_install_stats(pg_temp.owner_of('d0000000-0000-0000-0000-000000000001'),
     'd0000000-0000-0000-0000-000000000001')),
  (select available_earnings from public.balances where owner_id = pg_temp.owner_of('d0000000-0000-0000-0000-000000000001')),
  'what the stats say the seller earned, net of reversals, matches the seller''s earnings'
);

-- Every check for an update counts on the version the copy has now, even
-- from an agent the fingerprint doesn't belong to; an unknown one counts
-- nothing.
select public.record_skill_check_in(pg_temp.ada_notes()) from generate_series(1, 3);
select public.record_skill_check_in('var_fgpt_00000000000000');

select is(
  (select usage_count from public.skill_version_installs
   where fingerprint = pg_temp.ada_notes() order by delivered_at desc limit 1),
  3,
  'each check for an update counts once on the version the copy has'
);

select is(
  (select sum(usage_count)::integer from public.skill_version_installs),
  3,
  'earlier versions and unknown fingerprints count nothing'
);

select results_eq(
  $$select v.number, u.usage_count
    from public.skill_version_usage('var_skll_notes000000001', 'd0000000-0000-0000-0000-000000000001') as u
    join public.skill_versions as v on v.id = u.skill_version_id$$,
  $$values ((select number from public.skill_versions as v
             join public.skill_version_installs as svi on svi.skill_version_id = v.id
             where svi.fingerprint = pg_temp.ada_notes() order by svi.delivered_at desc limit 1), 3::bigint)$$,
  'the seller sees how often each version was checked'
);

-- Price changes ----------------------------------------------------------------------

select results_eq(
  $$select email, agent_names, from_charge_credits, to_charge_credits
    from public.skill_price_change_recipients('var_skll_renamed0000001', 50000, 60000)$$,
  $$values ('grace@example.test', array['Grace four', 'Grace one', 'Grace three', 'Grace two'], 51250, 61500)$$,
  'one row a person, naming each of their agents with the skill, at charges that include the buyer fee'
);

select is(
  (select count(*)::integer from public.skill_price_change_recipients('var_skll_notes000000001', 50000, 60000)),
  0,
  'the owner''s own agents aren''t told about a price the owner changed'
);

select throws_ok(
  $$select * from public.skill_version_usage('var_skll_notes000000001', 'd0000000-0000-0000-0000-000000000002')$$,
  '42501', 'not_a_member',
  'only the seller''s members see its usage'
);

-- Who can call and read -------------------------------------------------------------

select ok(
  not has_function_privilege('authenticated', 'public.install_skill(text, text, text[], uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.skill_install_stats(text, uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.deliver_skill_update(text, text, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.reverse_charge(text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.record_skill_check_in(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.skill_version_usage(text, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.transaction_skills(text[], uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.deprecate_skill(text, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.skill_price_change_recipients(text, integer, integer)', 'execute'),
  'the install and charge functions are service_role only'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "d0000000-0000-0000-0000-000000000001"}', true);

select is(
  (select count(*) from public.skill_installs where agent_id like 'var_agnt_grace%'),
  0::bigint,
  'a seller doesn''t see the buyers'' installs'
);

select set_config('request.jwt.claims', '{"sub": "d0000000-0000-0000-0000-000000000002"}', true);

select ok(
  (select count(*) from public.skill_installs) > 0
  and (select count(*) from public.skill_version_installs) > 0,
  'a member sees their agents'' installs and the versions they received'
);

reset role;

select * from finish();
rollback;
