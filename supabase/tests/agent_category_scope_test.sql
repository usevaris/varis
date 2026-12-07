begin;
select plan(4);

insert into auth.users (id, email)
values ('11111111-1111-1111-1111-111111111111', 'alice@example.test');

create temporary table t_owner on commit drop as
select (select owner_id from public.members
        where user_id = '11111111-1111-1111-1111-111111111111') as alice;

-- Read the slugs the seed already has rather than inserting new ones. The
-- tests then hold no assumption about the shape of categories.
create temporary table t_cat on commit drop as
select
  (select slug from public.categories where 'service' = any (domains) order by slug limit 1) as c1,
  (select slug from public.categories where 'service' = any (domains) order by slug offset 1 limit 1) as c2,
  (select slug from public.categories where 'service' = any (domains) order by slug offset 2 limit 1) as c3;

select public.create_agent(
  (select alice from t_owner), 'Scope agent',
  '11111111-1111-1111-1111-111111111111'::uuid,
  null, null, null);

select is(
  (select category_scope from public.agents
   where owner_id = (select alice from t_owner)),
  'all',
  'an agent created with no categories has scope all'
);

insert into public.agent_categories (agent_id, category_slug)
select id, (select c1 from t_cat) from public.agents
where owner_id = (select alice from t_owner);

select is(
  (select category_scope from public.agents
   where owner_id = (select alice from t_owner)),
  'listed',
  'inserting a category sets scope to listed'
);

insert into public.agent_categories (agent_id, category_slug)
select id, (select c2 from t_cat) from public.agents
where owner_id = (select alice from t_owner);

select is(
  (select category_scope from public.agents
   where owner_id = (select alice from t_owner)),
  'listed',
  'a second category keeps scope listed'
);

delete from public.agent_categories
where agent_id = (select id from public.agents
                  where owner_id = (select alice from t_owner));

select is(
  (select category_scope from public.agents
   where owner_id = (select alice from t_owner)),
  'all',
  'removing the last category returns scope to all'
);

select * from finish();
rollback;