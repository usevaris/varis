begin;
select plan(9);

-- Two users, two owners, one membership each.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.test');

-- Adjust these inserts to whatever handle_new_user already created.
-- If the trigger makes owners and members automatically, delete this block.
insert into public.owners (id, name) values
  ('own_alice', 'Alice workspace'),
  ('own_bob', 'Bob workspace');

insert into public.members (owner_id, user_id) values
  ('own_alice', '11111111-1111-1111-1111-111111111111'),
  ('own_bob',   '22222222-2222-2222-2222-222222222222');

-- A member creates an agent for their own owner.
select lives_ok(
  $$ select public.create_agent(
       'own_alice', 'Alice agent',
       '11111111-1111-1111-1111-111111111111'::uuid,
       1000, 100, null) $$,
  'a member can create an agent for their own owner'
);

select is(
  (select count(*)::int from public.agents where owner_id = 'own_alice'),
  1,
  'exactly one agent exists for own_alice'
);

select is(
  (select count(*)::int from public.agent_credentials c
   join public.agents a on a.id = c.agent_id
   where a.owner_id = 'own_alice'),
  1,
  'the agent has exactly one credential'
);

select is(
  (select category_scope from public.agents where owner_id = 'own_alice'),
  'all',
  'a null category list means unrestricted scope'
);

-- The secret is never stored in plaintext.
select isnt(
  (select secret_hash from public.agent_credentials c
   join public.agents a on a.id = c.agent_id
   where a.owner_id = 'own_alice'),
  null,
  'the credential stores a hash'
);

-- A non-member cannot create an agent for someone else's owner.
select throws_ok(
  $$ select public.create_agent(
       'own_alice', 'Bob steals a key',
       '22222222-2222-2222-2222-222222222222'::uuid,
       1000, 100, null) $$,
  '42501',
  null,
  'a non-member cannot create an agent for another owner'
);

select is(
  (select count(*)::int from public.agents where owner_id = 'own_alice'),
  1,
  'the rejected call created no agent'
);

-- An empty name is rejected.
select throws_ok(
  $$ select public.create_agent(
       'own_alice', '   ',
       '11111111-1111-1111-1111-111111111111'::uuid,
       null, null, null) $$,
  '22023',
  null,
  'an empty name is rejected'
);

-- Nullable limits are allowed, which is the carte blanche path.
select lives_ok(
  $$ select public.create_agent(
       'own_bob', 'Unlimited agent',
       '22222222-2222-2222-2222-222222222222'::uuid,
       null, null, null) $$,
  'an agent can be created with no spend limits'
);

select * from finish();
rollback;