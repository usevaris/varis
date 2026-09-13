begin;
select plan(11);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.test');

-- Delete this block if handle_new_user already creates owners and members.
insert into public.owners (id, name) values
  ('own_alice', 'Alice workspace'), ('own_bob', 'Bob workspace');

insert into public.members (owner_id, user_id) values
  ('own_alice', '11111111-1111-1111-1111-111111111111'),
  ('own_bob',   '22222222-2222-2222-2222-222222222222');

-- Creation --------------------------------------------------------------------

select lives_ok(
  $$ select public.create_developer_key(
       'own_alice', 'CI key',
       '11111111-1111-1111-1111-111111111111'::uuid) $$,
  'a member can create a developer key'
);

select isnt(
  (select secret_hash from public.developer_keys where owner_id = 'own_alice'),
  null,
  'the key is stored as a hash'
);

-- The plaintext secret must not be recoverable from the row.
select is(
  (select count(*)::int from public.developer_keys
   where owner_id = 'own_alice' and secret_hash like 'var_sk_%'),
  0,
  'the stored hash is not the plaintext secret'
);

select throws_ok(
  $$ select public.create_developer_key(
       'own_alice', '   ',
       '11111111-1111-1111-1111-111111111111'::uuid) $$,
  '22023',
  null,
  'an empty key name is rejected'
);

-- Authorization ---------------------------------------------------------------

select throws_ok(
  $$ select public.create_developer_key(
       'own_alice', 'Bob steals a key',
       '22222222-2222-2222-2222-222222222222'::uuid) $$,
  '42501',
  null,
  'a non-member cannot create a key for another owner'
);

-- The cap ---------------------------------------------------------------------

-- One key already exists, so add nine more to reach the cap of ten.
do $$
begin
  for i in 2..10 loop
    perform public.create_developer_key(
      'own_alice', 'key ' || i,
      '11111111-1111-1111-1111-111111111111'::uuid);
  end loop;
end;
$$;

select throws_ok(
  $$ select public.create_developer_key(
       'own_alice', 'one too many',
       '11111111-1111-1111-1111-111111111111'::uuid) $$,
  '54000',
  null,
  'the eleventh active key is rejected'
);

-- Revoking frees a slot.
select public.revoke_developer_key(
  (select id from public.developer_keys
   where owner_id = 'own_alice' and revoked_at is null limit 1),
  '11111111-1111-1111-1111-111111111111'::uuid);

select lives_ok(
  $$ select public.create_developer_key(
       'own_alice', 'replacement',
       '11111111-1111-1111-1111-111111111111'::uuid) $$,
  'revoking a key frees a slot under the cap'
);

-- Revocation is one-way --------------------------------------------------------

select is(
  (select count(*)::int from public.developer_keys
   where owner_id = 'own_alice' and revoked_at is not null),
  1,
  'exactly one key is revoked and it stays revoked'
);

-- Scopes and revocation audit --------------------------------------------------

select is(
  (select scopes from public.developer_keys
   where owner_id = 'own_alice' and name = 'CI key'),
  array['services:write', 'transactions:read'],
  'a new key defaults to every scope'
);

select isnt(
  (select revoked_by_user_id from public.developer_keys
   where owner_id = 'own_alice' and revoked_at is not null limit 1),
  null,
  'revoking records who did it'
);

-- A non-member cannot revoke someone else's key.
select throws_ok(
  $$ select public.revoke_developer_key(
       (select id from public.developer_keys
        where owner_id = 'own_alice' and revoked_at is null limit 1),
       '22222222-2222-2222-2222-222222222222'::uuid) $$,
  '42501',
  null,
  'a non-member cannot revoke another owner''s key'
);

select * from finish();
rollback;