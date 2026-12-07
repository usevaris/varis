-- Publishing skills. lib/skills/publishing/pipeline.ts decides what each skill in a push
-- or upload needs; these functions write it, each in one transaction, and
-- enforce the rules a race could otherwise slip past:
--
--   new_skill_id                  an ID for a skill about to be created, so
--                                 its files can be stored before it exists.
--   publish_skill                 a new version, or only a new listing, for
--                                 one skill. Creates the skill on its first
--                                 version.
--   deprecate_missing_skills      a repository's skills that left it.
--   request_skill_link            a repository asks to take over an
--                                 uploaded skill (L3).
--   approve_skill_link,
--   decline_skill_link            the owner's answer.
--   disconnect_skill_repository   hands a skill back to the dashboard (L4).
--
-- Security definer, service_role only. Every caller passes the acting user,
-- taken from a verified push or the session, and each function that acts
-- for a person checks their membership itself.

-- The price an update delivered today pays: the current price once it has
-- stood for 30 days, the settled one until then (spec, "Price changes").
create or replace function private.skill_update_price_credits(arg_skill_id text)
returns integer
language sql
stable
set search_path = public, pg_temp
as $$
  select case
    when s.price_changed_at is null or s.price_changed_at <= now() - interval '30 days'
      then s.price_credits
    else s.settled_price_credits
  end
  from public.skills as s
  where s.id = arg_skill_id;
$$;

revoke all on function private.skill_update_price_credits(text) from public;

-- A repository's owner/name, from its latest push. For messages.
create or replace function private.github_repository_full_name(arg_repository_id bigint)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select d.repository_full_name
  from public.github_deliveries as d
  where d.repository_id = arg_repository_id
  order by d.received_at desc
  limit 1;
$$;

revoke all on function private.github_repository_full_name(bigint) from public;

-- Applies a listing, { "price_credits": int, "categories": [slug] }, to a
-- skill that exists. A new price applies to new installs now; the one it
-- replaces becomes the settled price for updates if it had stood 30 days.
create or replace function private.apply_skill_listing(
  arg_skill_id text,
  arg_listing jsonb
)
returns void
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  let_price integer := (arg_listing ->> 'price_credits')::integer;
  let_categories text[] := array(
    select jsonb_array_elements_text(coalesce(arg_listing -> 'categories', '[]'::jsonb))
  );
begin
  if let_price is null or let_price < 0 then
    raise exception 'invalid_listing' using errcode = '22023';
  end if;

  update public.skills as s
  set settled_price_credits = case
        when s.price_changed_at is null or s.price_changed_at <= now() - interval '30 days'
          then s.price_credits
        else s.settled_price_credits
      end,
      price_changed_at = now(),
      price_credits = let_price
  where s.id = arg_skill_id
    and s.price_credits <> let_price;

  delete from public.skill_category_assignments as a
  where a.skill_id = arg_skill_id
    and a.category_slug <> all (let_categories);

  insert into public.skill_category_assignments (skill_id, category_slug)
  select arg_skill_id, c
  from unnest(let_categories) as c
  on conflict do nothing;
end;
$$;

-- new_skill_id: a fresh skill ID. A new skill's files go in the bucket under
-- its ID before publish_skill creates its row, so the pipeline asks for one
-- first. An ID that's never used costs nothing.
create or replace function public.new_skill_id()
returns text
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select private.generate_id('skll');
$$;

comment on function public.new_skill_id() is
  'A fresh skill ID, for storing a new skill''s files before its row exists.';

-- publish_skill: one skill's result from a push or an upload.
--
-- arg_skill_id is the skill the caller stored files for: the existing
-- skill's ID, or one from new_skill_id for a skill it believes is new. If
-- the database disagrees, because another run created the skill first, this
-- raises skill_version_conflict, and the caller tries again with the real
-- ID.
--
-- arg_source says where it came from:
--   { "kind": "github", "repository_id", "delivery_id", "tree_sha",
--     "source_path" }
--   { "kind": "upload" }
-- arg_listing: { "price_credits", "categories" }.
-- arg_version: null when only the listing changed, else { "bundle_hash",
--   "storage_prefix", "files", "skill_md_hash", "description",
--   "license_spdx_id", "license_file", "status", "tier",
--   "change_basis_points" },
--   with every file already in the bucket under storage_prefix. Its
--   description becomes the skill's when the version is approved: search
--   shows what agents receive.
--
-- arg_expected_version_id is the latest version the caller compared
-- against, null when it saw none. If another run published since, this
-- raises skill_version_conflict (40001), and the caller tries again.
--
-- The source rules, which raise rather than write:
--   skill_link_required         a push for a skill published from the
--                               dashboard: the owner must approve (L3).
--   skill_linked_elsewhere      a push for a skill linked to another
--                               repository that still publishes it (N4). A
--                               deprecated skill, one that left its
--                               repository, moves to the new one.
--   skill_linked_to_repository  an upload for a skill a repository
--                               publishes (L4).
-- Both linked_ errors carry the repository's owner/name as their detail.
--
-- owner_slug_required: the owner has no slug yet. Skills are installed as
-- owner/name, so the dashboard asks for one before the first repository or
-- upload; this is the backstop.
--
-- arg_predecessor_skill_id names the skill this one replaces, found by
-- rename or re-add detection: it's deprecated, and points here.
create or replace function public.publish_skill(
  arg_owner_id text,
  arg_user_id uuid,
  arg_skill_id text,
  arg_name text,
  arg_expected_version_id text,
  arg_predecessor_skill_id text,
  arg_source jsonb,
  arg_listing jsonb,
  arg_version jsonb
)
returns table (
  published_skill_id text,
  published_version_id text,
  published_version_number integer,
  skill_created boolean
)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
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
  if (select o.slug from public.owners as o where o.id = arg_owner_id) is null then
    raise exception 'owner_slug_required' using errcode = 'P0001';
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
$$;

comment on function public.publish_skill(text, uuid, text, text, text, text, jsonb, jsonb, jsonb) is
  'Publishes one skill''s new version or listing from a push or upload, enforcing source links and version order.';

-- deprecate_missing_skills: after a push, deprecates the repository's
-- skills that aren't in it any more. arg_present_names lists every skill
-- folder in the push, published or failed: a skill that fails is still
-- there. Returns the names deprecated.
create or replace function public.deprecate_missing_skills(
  arg_owner_id text,
  arg_user_id uuid,
  arg_repository_id bigint,
  arg_present_names text[]
)
returns setof text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  return query
  update public.skills as s
  set deprecated_at = now(), updated_at = now()
  where s.owner_id = arg_owner_id
    and s.github_repository_id = arg_repository_id
    and s.deprecated_at is null
    and s.name <> all (coalesce(arg_present_names, '{}'))
  returning s.name;
end;
$$;

comment on function public.deprecate_missing_skills(text, uuid, bigint, text[]) is
  'Deprecates a repository''s skills that left it. Returns their names.';

-- request_skill_link: a push holds a skill published from the dashboard
-- (L3). Moves the pending request from that repository to this push, or
-- opens one. Returns its ID.
create or replace function public.request_skill_link(
  arg_owner_id text,
  arg_name text,
  arg_delivery_id text
)
returns bigint
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  let_skill_id text;
  let_repository_id bigint;
  let_request_id bigint;
begin
  -- Locked, so two pushes from one repository can't open two requests.
  select s.id into let_skill_id
  from public.skills as s
  where s.owner_id = arg_owner_id and s.name = arg_name
  for update;
  if let_skill_id is null then
    raise exception 'skill_not_found' using errcode = 'P0002';
  end if;

  select d.repository_id into let_repository_id
  from public.github_deliveries as d
  where d.id = arg_delivery_id and d.owner_id = arg_owner_id;
  if let_repository_id is null then
    raise exception 'delivery_not_found' using errcode = 'P0002';
  end if;

  update public.skill_link_requests as r
  set github_delivery_id = arg_delivery_id, updated_at = now()
  from public.github_deliveries as d
  where d.id = r.github_delivery_id
    and r.skill_id = let_skill_id
    and r.status = 'pending'
    and d.repository_id = let_repository_id
  returning r.id into let_request_id;

  if let_request_id is null then
    insert into public.skill_link_requests (skill_id, github_delivery_id)
    values (let_skill_id, arg_delivery_id)
    returning id into let_request_id;
  end if;

  return let_request_id;
end;
$$;

comment on function public.request_skill_link(text, text, text) is
  'Asks the owner to let a push''s repository take over a dashboard-published skill. Returns the request ID.';

-- approve_skill_link: the owner lets the repository update the skill. Links
-- them, declines the skill's other pending requests, and reopens the
-- repository's latest finished push so its copy publishes as the next
-- version. Returns that push's delivery ID, for the caller to process, or
-- null when none can be reopened.
create or replace function public.approve_skill_link(
  arg_request_id bigint,
  arg_user_id uuid
)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  let_skill public.skills%rowtype;
  let_repository_id bigint;
  let_delivery_id text;
begin
  select s.* into let_skill
  from public.skill_link_requests as r
  join public.skills as s on s.id = r.skill_id
  where r.id = arg_request_id and r.status = 'pending'
  for update of r, s;
  if not found then
    raise exception 'link_request_not_found' using errcode = 'P0002';
  end if;

  if not public.is_member(let_skill.owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if let_skill.github_repository_id is not null then
    raise exception 'skill_already_linked'
      using errcode = 'P0001',
            detail = coalesce(private.github_repository_full_name(let_skill.github_repository_id), '');
  end if;

  select d.repository_id into let_repository_id
  from public.skill_link_requests as r
  join public.github_deliveries as d on d.id = r.github_delivery_id
  where r.id = arg_request_id;

  update public.skills
  set github_repository_id = let_repository_id, updated_at = now()
  where id = let_skill.id;

  update public.skill_link_requests as r
  set status = case when r.id = arg_request_id then 'approved' else 'declined' end,
      decided_by_user_id = arg_user_id,
      decided_at = now(),
      updated_at = now()
  where r.skill_id = let_skill.id and r.status = 'pending';

  -- The repository's latest push, finished or not. A push still waiting
  -- (a newer one, or one an earlier approval in the same batch reopened)
  -- publishes with this link when it runs, so reopening does nothing and
  -- this returns null. Never an older push: its files would be stale.
  select d.id into let_delivery_id
  from public.github_deliveries as d
  where d.repository_id = let_repository_id
  order by d.received_at desc
  limit 1;

  return private.reopen_github_delivery(let_delivery_id);
end;
$$;

comment on function public.approve_skill_link(bigint, uuid) is
  'Links a dashboard skill to the repository that asked, and reopens its latest push. Returns that delivery ID, or null when the latest push is still waiting to run.';

-- decline_skill_link: the owner keeps the skill on the dashboard. The
-- repository's copy keeps failing until it's renamed or a later request is
-- approved.
create or replace function public.decline_skill_link(
  arg_request_id bigint,
  arg_user_id uuid
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  let_owner_id text;
begin
  select s.owner_id into let_owner_id
  from public.skill_link_requests as r
  join public.skills as s on s.id = r.skill_id
  where r.id = arg_request_id and r.status = 'pending';
  if let_owner_id is null then
    return false;
  end if;
  if not public.is_member(let_owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  update public.skill_link_requests
  set status = 'declined', decided_by_user_id = arg_user_id,
      decided_at = now(), updated_at = now()
  where id = arg_request_id and status = 'pending';
  return found;
end;
$$;

comment on function public.decline_skill_link(bigint, uuid) is
  'Declines a repository''s request to take over a dashboard skill.';

-- disconnect_skill_repository: hands a skill back to the dashboard (L4),
-- history intact. The repository's later pushes for it fail until the owner
-- approves a link again.
create or replace function public.disconnect_skill_repository(
  arg_skill_id text,
  arg_user_id uuid
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  let_owner_id text;
begin
  select s.owner_id into let_owner_id from public.skills as s where s.id = arg_skill_id;
  if let_owner_id is null then
    return false;
  end if;
  if not public.is_member(let_owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  update public.skills
  set github_repository_id = null,
      source_path = null,
      last_tree_sha = null,
      updated_at = now()
  where id = arg_skill_id and github_repository_id is not null;
  return found;
end;
$$;

comment on function public.disconnect_skill_repository(text, uuid) is
  'Hands a repository-published skill back to the dashboard.';

-- deprecate_skill: the owner retires a skill from /a/skills. Agents that
-- have it keep the version they have; nobody new can install it, and it
-- leaves search.
--
-- Dashboard skills only. A repository skill is retired by deleting its
-- folder and pushing (deprecate_missing_skills): the repository is its one
-- source, and a push still holding the folder would publish it again.
-- Raises not_a_member and skill_linked_to_repository; returns false when no
-- live skill has that ID.
create or replace function public.deprecate_skill(
  arg_skill_id text,
  arg_user_id uuid
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  let_skill public.skills;
begin
  select * into let_skill from public.skills as s where s.id = arg_skill_id;
  if not found then
    return false;
  end if;
  if not public.is_member(let_skill.owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if let_skill.github_repository_id is not null then
    raise exception 'skill_linked_to_repository' using errcode = '55000';
  end if;

  update public.skills
  set deprecated_at = now(), updated_at = now()
  where id = arg_skill_id and deprecated_at is null;
  return found;
end;
$$;

comment on function public.deprecate_skill(text, uuid) is
  'Retires a dashboard-published skill: existing installs keep it, new ones can''t start.';

-- skill_versions_guard_update: versions are immutable. Only status moves,
-- for the validation stage.
create or replace function private.skill_versions_guard_update()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if (to_jsonb(new) - 'status') is distinct from (to_jsonb(old) - 'status') then
    raise exception 'skill_version_immutable' using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger skill_versions_guard_update_trigger
  before update on public.skill_versions
  for each row
  execute function private.skill_versions_guard_update();
