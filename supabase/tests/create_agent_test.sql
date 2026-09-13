begin;
select plan(9);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.test');

create temporary table t_owner on commit drop as
select
  (select owner_id from public.members
   where user_id = '11111111-1111-1111-1111-111111111111') as alice,
  (select owner_id from public.members
   where user_id = '22222222-2222-2222-2222-222222222222') as bob;

select lives_ok(
  format($$ select public.create_agent(
       %L, 'Alice agent',
       '11111111-1111-1111-1111-111111111111'::uuid,
       1000, 100, null) $$, (select alice from t_owner)),
  'a member can create an agent for their own owner'
);

select is(
  (select count(*)::int from public.agents
   where owner_id = (select alice from t_owner)),
  1,
  'exactly one agent exists for alice'
);

select is(
  (select count(*)::int from public.agent_credentials c
   join public.agents a on a.id = c.agent_id
   where a.owner_id = (select alice from t_owner)),
  1,
  'the agent has exactly one credential'
);

select is(
  (select category_scope from public.agents
   where owner_id = (select alice from t_owner)),
  'all',
  'a null category list means unrestricted scope'
);

select isnt(
  (select secret_hash from public.agent_credentials c
   join public.agents a on a.id = c.agent_id
   where a.owner_id = (select alice from t_owner)),
  null,
  'the credential stores a hash'
);

select throws_ok(
  format($$ select public.create_agent(
       %L, 'Bob steals a key',
       '22222222-2222-2222-2222-222222222222'::uuid,
       1000, 100, null) $$, (select alice from t_owner)),
  '42501',
  null,
  'a non-member cannot create an agent for another owner'
);

select is(
  (select count(*)::int from public.agents
   where owner_id = (select alice from t_owner)),
  1,
  'the rejected call created no agent'
);

select throws_ok(
  format($$ select public.create_agent(
       %L, '   ', '11111111-1111-1111-1111-111111111111'::uuid,
       null, null, null) $$, (select alice from t_owner)),
  '22023',
  null,
  'an empty name is rejected'
);

select lives_ok(
  format($$ select public.create_agent(
       %L, 'Unlimited agent',
       '22222222-2222-2222-2222-222222222222'::uuid,
       null, null, null) $$, (select bob from t_owner)),
  'an agent can be created with no spend limits'
);

select * from finish();
rollback;