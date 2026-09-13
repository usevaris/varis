begin;
select plan(4);

insert into auth.users (id, email)
values ('11111111-1111-1111-1111-111111111111', 'alice@example.test');

insert into public.owners (id, name) values ('own_alice', 'Alice workspace');
insert into public.members (owner_id, user_id)
values ('own_alice', '11111111-1111-1111-1111-111111111111');

-- Created with no categories, so the scope is unrestricted.
select public.create_agent(
  'own_alice', 'Scope agent',
  '11111111-1111-1111-1111-111111111111'::uuid,
  null, null, null);

select is(
  (select category_scope from public.agents where owner_id = 'own_alice'),
  'all',
  'an agent created with no categories has scope all'
);

-- Inserting a category flips the scope.
insert into public.agent_categories (agent_id, category_slug)
select id, (select slug from public.service_categories limit 1)
from public.agents where owner_id = 'own_alice';

select is(
  (select category_scope from public.agents where owner_id = 'own_alice'),
  'listed',
  'inserting a category sets scope to listed'
);

-- A second category keeps it listed.
insert into public.agent_categories (agent_id, category_slug)
select id, (select slug from public.service_categories offset 1 limit 1)
from public.agents where owner_id = 'own_alice';

select is(
  (select category_scope from public.agents where owner_id = 'own_alice'),
  'listed',
  'a second category keeps scope listed'
);

-- Removing every category returns the scope to all.
delete from public.agent_categories
where agent_id = (select id from public.agents where owner_id = 'own_alice');

select is(
  (select category_scope from public.agents where owner_id = 'own_alice'),
  'all',
  'removing the last category returns scope to all'
);

select * from finish();
rollback;