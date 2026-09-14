begin;
select plan(11);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.test');

create temporary table t_owner on commit drop as
select
  (select owner_id from public.members
   where user_id = '11111111-1111-1111-1111-111111111111') as alice,
  (select owner_id from public.members
   where user_id = '22222222-2222-2222-2222-222222222222') as bob;

-- Creation --------------------------------------------------------------------

select lives_ok(
  format($$ select public.create_developer_key(
       %L, 'CI key',
       '11111111-1111-1111-1111-111111111111'::uuid) $$,
    (select alice from t_owner)),
  'a member can create a developer key'
);

select isnt(
  (select secret_hash from public.developer_keys
   where owner_id = (select alice from t_owner)),
  null,
  'the key is stored as a hash'
);

-- The plaintext secret must not be recoverable from the row.
select is(
  (select count(*)::int from public.developer_keys
   where owner_id = (select alice from t_owner)
     and secret_hash like 'var_sk_%'),
  0,
  'the stored hash is not the plaintext secret'
);

select throws_ok(
  format($$ select public.create_developer_key(
       %L, '   ', '11111111-1111-1111-1111-111111111111'::uuid) $$,
    (select alice from t_owner)),
  '22023',
  null,
  'an empty key name is rejected'
);

-- Authorization ---------------------------------------------------------------

select throws_ok(
  format($$ select public.create_developer_key(
       %L, 'Bob steals a key',
       '22222222-2222-2222-2222-222222222222'::uuid) $$,
    (select alice from t_owner)),
  '42501',
  null,
  'a non-member cannot create a key for another owner'
);

-- The cap ---------------------------------------------------------------------

do $$
declare
  let_owner_id text;
begin
  select alice into let_owner_id from t_owner;
  for i in 2..10 loop
    perform public.create_developer_key(
      let_owner_id, 'key ' || i,
      '11111111-1111-1111-1111-111111111111'::uuid);
  end loop;
end;
$$;

select throws_ok(
  format($$ select public.create_developer_key(
       %L, 'one too many',
       '11111111-1111-1111-1111-111111111111'::uuid) $$,
    (select alice from t_owner)),
  '54000',
  null,
  'the eleventh active key is rejected'
);

select public.revoke_developer_key(
  (select id from public.developer_keys
   where owner_id = (select alice from t_owner) and revoked_at is null limit 1),
  '11111111-1111-1111-1111-111111111111'::uuid);

select lives_ok(
  format($$ select public.create_developer_key(
       %L, 'replacement',
       '11111111-1111-1111-1111-111111111111'::uuid) $$,
    (select alice from t_owner)),
  'revoking a key frees a slot under the cap'
);

select is(
  (select count(*)::int from public.developer_keys
   where owner_id = (select alice from t_owner) and revoked_at is not null),
  1,
  'exactly one key is revoked and it stays revoked'
);

-- Scopes and revocation audit --------------------------------------------------

select is(
  (select scopes from public.developer_keys
   where owner_id = (select alice from t_owner) and name = 'CI key'),
  array['services:write', 'transactions:read'],
  'a new key defaults to every scope'
);

select isnt(
  (select revoked_by_user_id from public.developer_keys
   where owner_id = (select alice from t_owner)
     and revoked_at is not null limit 1),
  null,
  'revoking records who did it'
);

select throws_ok(
  format($$ select public.revoke_developer_key(
       %L, '22222222-2222-2222-2222-222222222222'::uuid) $$,
    (select id from public.developer_keys
     where owner_id = (select alice from t_owner)
       and revoked_at is null limit 1)),
  '42501',
  null,
  'a non-member cannot revoke another owner''s key'
);

select * from finish();
rollback;