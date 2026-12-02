-- Skill discovery, for find_skill: published, live skills only, ranked.
--
-- A skill is listed when it isn't deprecated (Q23), has an approved version
-- to deliver, and its owner has a slug, so it installs as owner/name.
--
-- Ranking (Q22): skills in the asking agent's own categories first, when
-- the agent is limited to listed categories; then by text match; then by
-- ID, so the order is total. Nothing is hidden for being outside the
-- agent's categories: an install is never blocked by them.
--
-- price_credits is the install charge, the buyer fee included, as
-- search_services shows a call's. licence is the latest version's SPDX
-- identifier, `custom` for the creator's own file, or LicenseRef-Varis for
-- Varis's default.
create or replace function public.search_skills (
  arg_query text default null,
  arg_agent_id text default null,
  arg_limit integer default 10,
  -- One skill by ID, for get_skill's offer to buy.
  arg_skill_id text default null
)
returns table (
  id text,
  handle text,
  name text,
  description text,
  owner_name text,
  price_credits integer,
  version_number integer,
  licence text,
  categories text[],
  in_agent_categories boolean,
  rank real
)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_query tsquery;
  let_limit integer := least(greatest(coalesce(arg_limit, 10), 1), 50);
  let_listed text[];
begin
  if arg_query is not null and length(trim(arg_query)) > 0 then
    let_query := websearch_to_tsquery('english', arg_query);
  end if;

  -- The agent's own categories, when it's limited to some.
  select array_agg(ac.category_slug) into let_listed
  from public.agents as a
  join public.agent_categories as ac on ac.agent_id = a.id
  where a.id = arg_agent_id and a.category_scope = 'listed';

  return query
  select
    s.id,
    o.slug || '/' || s.name,
    s.name,
    s.description,
    o.name,
    s.price_credits + private.buyer_fee_credits(s.price_credits),
    v.number,
    coalesce(v.license_spdx_id, case when v.license_file is not null then 'custom' else 'LicenseRef-Varis' end),
    coalesce(
      array(select a.category_slug from public.skill_category_assignments as a
            where a.skill_id = s.id order by a.category_slug),
      array[]::text[]
    ),
    exists (
      select 1 from public.skill_category_assignments as a
      where a.skill_id = s.id and a.category_slug = any (coalesce(let_listed, array[]::text[]))
    ) as in_agent_categories,
    case when let_query is null then 0::real else ts_rank(s.search_vector, let_query) end as rank
  from public.skills as s
  join public.owners as o on o.id = s.owner_id
  cross join lateral private.latest_approved_skill_version(s.id) as v
  where s.deprecated_at is null
    and o.slug is not null
    and v.id is not null
    and (arg_skill_id is null or s.id = arg_skill_id)
    and (let_query is null or s.search_vector @@ let_query)
  order by in_agent_categories desc, rank desc, s.id
  limit let_limit;
end;
$$;
