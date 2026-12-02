SET local check_function_bodies = off;

ALTER TABLE "public"."skill_versions"
  ADD COLUMN "change_basis_points" integer;

CREATE OR REPLACE FUNCTION public.publish_skill (
  arg_owner_id             text,
  arg_user_id              uuid,
  arg_skill_id             text,
  arg_name                 text,
  arg_expected_version_id  text,
  arg_predecessor_skill_id text,
  arg_source               jsonb,
  arg_listing              jsonb,
  arg_version              jsonb
)
  RETURNS TABLE (
    published_skill_id       text,
    published_version_id     text,
    published_version_number integer,
    skill_created            boolean
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_kind text := arg_source ->> 'kind';
  let_repository_id bigint := (arg_source ->> 'repository_id')::bigint;
  let_skill public.skills%rowtype;
  let_created boolean := false;
  let_latest_id text;
  let_latest_number integer;
  let_version_id text;
  let_version_number integer;
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if let_kind is null or let_kind not in ('github', 'upload') then
    raise exception 'invalid_source' using errcode = '22023';
  end if;

  select * into let_skill
  from public.skills as s
  where s.owner_id = arg_owner_id and s.name = arg_name
  for update;

  if found and let_skill.id <> arg_skill_id then
    raise exception 'skill_version_conflict' using errcode = '40001';
  end if;

  if not found then
    if arg_version is null then
      raise exception 'skill_version_required' using errcode = '22023';
    end if;
    -- The first price applies to updates at once, so it's settled too.
    insert into public.skills (
      id, owner_id, name, created_by_user_id, description, price_credits, settled_price_credits
    )
    values (
      arg_skill_id, arg_owner_id, arg_name, arg_user_id, arg_version ->> 'description',
      (arg_listing ->> 'price_credits')::integer, (arg_listing ->> 'price_credits')::integer
    )
    returning * into let_skill;
    let_created := true;
  elsif let_kind = 'github' and let_skill.github_repository_id is null then
    raise exception 'skill_link_required' using errcode = 'P0001';
  elsif let_kind = 'github'
    and let_skill.github_repository_id <> let_repository_id
    and let_skill.deprecated_at is null
  then
    raise exception 'skill_linked_elsewhere'
      using errcode = 'P0001',
            detail = coalesce(private.github_repository_full_name(let_skill.github_repository_id), '');
  elsif let_kind = 'upload' and let_skill.github_repository_id is not null then
    raise exception 'skill_linked_to_repository'
      using errcode = 'P0001',
            detail = coalesce(private.github_repository_full_name(let_skill.github_repository_id), '');
  end if;

  select v.id, v.number into let_latest_id, let_latest_number
  from public.skill_versions as v
  where v.skill_id = let_skill.id
  order by v.number desc
  limit 1;

  if let_latest_id is distinct from arg_expected_version_id then
    raise exception 'skill_version_conflict' using errcode = '40001';
  end if;

  if arg_version is not null then
    insert into public.skill_versions (
      skill_id, number, bundle_hash, storage_prefix, files, skill_md_hash,
      license_spdx_id, license_file, status, tier, change_basis_points,
      created_by_user_id, github_delivery_id
    )
    values (
      let_skill.id,
      coalesce(let_latest_number, 0) + 1,
      arg_version ->> 'bundle_hash',
      arg_version ->> 'storage_prefix',
      arg_version -> 'files',
      arg_version ->> 'skill_md_hash',
      arg_version ->> 'license_spdx_id',
      arg_version ->> 'license_file',
      arg_version ->> 'status',
      arg_version ->> 'tier',
      (arg_version ->> 'change_basis_points')::integer,
      arg_user_id,
      case when let_kind = 'github' then arg_source ->> 'delivery_id' end
    )
    returning id, number into let_version_id, let_version_number;
  end if;

  perform private.apply_skill_listing(let_skill.id, arg_listing);

  -- Where it publishes from now, and alive again if it had left.
  update public.skills as s
  set github_repository_id = case when let_kind = 'github' then let_repository_id else s.github_repository_id end,
      source_path = case when let_kind = 'github' then arg_source ->> 'source_path' else s.source_path end,
      last_tree_sha = case when let_kind = 'github' then arg_source ->> 'tree_sha' else s.last_tree_sha end,
      description = case
        when arg_version ->> 'status' = 'approved' then arg_version ->> 'description'
        else s.description
      end,
      deprecated_at = null,
      successor_skill_id = null,
      updated_at = now()
  where s.id = let_skill.id;

  if arg_predecessor_skill_id is not null then
    update public.skills as s
    set deprecated_at = coalesce(s.deprecated_at, now()),
        successor_skill_id = let_skill.id,
        updated_at = now()
    where s.id = arg_predecessor_skill_id
      and s.owner_id = arg_owner_id
      and s.id <> let_skill.id
      and s.successor_skill_id is null;
    if not found then
      raise exception 'predecessor_invalid' using errcode = '22023';
    end if;
  end if;

  return query select let_skill.id, let_version_id, let_version_number, let_created;
end;
$function$;

ALTER TABLE "public"."skill_versions"
  ADD CONSTRAINT "skill_versions_change_basis_points_positive" CHECK ((change_basis_points >= 0));

ALTER TABLE "public"."skill_versions"
  ADD CONSTRAINT "skill_versions_tier_shape" CHECK (((tier IS NULL) = (change_basis_points IS NULL)));
