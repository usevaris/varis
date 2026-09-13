-- Keeps agents.category_scope consistent with the rows in agent_categories.
-- Without this, a client-side insert into agent_categories leaves the parent
-- reading 'all', and the gateway authorizes a restricted agent against every
-- category.
create or replace function public.sync_agent_category_scope()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  let_agent_id text;
  let_count integer;
begin
  if tg_op = 'DELETE' then
    let_agent_id := old.agent_id;
  else
    let_agent_id := new.agent_id;
  end if;

  select count(*) into let_count
  from public.agent_categories
  where agent_id = let_agent_id;

  update public.agents
  set category_scope = case when let_count = 0 then 'all' else 'listed' end
  where id = let_agent_id;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger agent_categories_sync_scope
after insert or delete on public.agent_categories
for each row
execute function public.sync_agent_category_scope();