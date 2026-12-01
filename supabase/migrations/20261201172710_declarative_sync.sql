SET local check_function_bodies = off;

DROP FUNCTION "public"."claim_github_delivery"(text, integer);

CREATE TABLE "public"."skill_category_assignments" (
  "skill_id"      text NOT NULL,
  "category_slug" text NOT NULL,
  CONSTRAINT "skill_category_assignments_pkey" PRIMARY KEY (skill_id, category_slug)
);

ALTER TABLE "public"."skill_category_assignments"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."skill_link_requests" (
  "id"                 bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "skill_id"           text                     NOT NULL,
  "github_delivery_id" text                     NOT NULL,
  "status"             text                     NOT NULL DEFAULT 'pending'::text,
  "decided_by_user_id" uuid,
  "decided_at"         timestamp with time zone,
  "created_at"         timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"         timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "skill_link_requests_decided_shape" CHECK ((((status = 'pending'::text) = (decided_at IS NULL)) AND ((decided_at IS NULL) = (decided_by_user_id IS NULL)))),
  CONSTRAINT "skill_link_requests_pkey" PRIMARY KEY (id),
  CONSTRAINT "skill_link_requests_status" CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'declined'::text])))
);

ALTER TABLE "public"."skill_link_requests"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."skill_versions" (
  "skill_id"           text                     NOT NULL,
  "number"             integer                  NOT NULL,
  "bundle_hash"        text                     NOT NULL,
  "storage_prefix"     text                     NOT NULL,
  "files"              jsonb                    NOT NULL,
  "skill_md_hash"      text                     NOT NULL,
  "license_kind"       text                     NOT NULL,
  "license_spdx_id"    text,
  "license_file"       text,
  "status"             text                     NOT NULL,
  "tier"               text,
  "created_by_user_id" uuid                     NOT NULL,
  "github_delivery_id" text,
  "created_at"         timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "skill_versions_bundle_hash_format" CHECK ((bundle_hash ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "skill_versions_files_shape" CHECK (((jsonb_typeof(files) = 'array'::text) AND ((jsonb_array_length(files) >= 1) AND (jsonb_array_length(files) <= 200)))),
  CONSTRAINT "skill_versions_license_kind" CHECK ((license_kind = ANY (ARRAY['default'::text, 'file'::text, 'spdx'::text]))),
  CONSTRAINT "skill_versions_license_shape" CHECK ((((license_kind = 'spdx'::text) = (license_spdx_id IS NOT NULL)) AND ((license_kind = 'file'::text) = (license_file IS
    NOT NULL)))),
  CONSTRAINT "skill_versions_number_positive" CHECK ((number >= 1)),
  CONSTRAINT "skill_versions_number_unique" UNIQUE (skill_id, number),
  CONSTRAINT "skill_versions_skill_md_hash_format" CHECK ((skill_md_hash ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "skill_versions_status" CHECK ((status = ANY (ARRAY['approved'::text, 'held'::text, 'blocked'::text]))),
  CONSTRAINT "skill_versions_storage_prefix_shape" CHECK ((storage_prefix ~~ (((skill_id || '/versions/'::text) || bundle_hash) || '/%/'::text))),
  CONSTRAINT "skill_versions_tier" CHECK ((tier = ANY (ARRAY['free'::text, 'qualifying'::text, 'overhaul'::text]))),
  "id"                 text                     NOT NULL DEFAULT private.generate_id('skvr'::text),
  CONSTRAINT "skill_versions_id_format" CHECK ((id ~ '^var_skvr_[0-9A-Za-z]{14}$'::text)),
  CONSTRAINT "skill_versions_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."skill_versions"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."skills" (
  "owner_id"              text                     NOT NULL,
  "name"                  text                     NOT NULL,
  "created_by_user_id"    uuid                     NOT NULL,
  "description"           text                     NOT NULL,
  "price_credits"         integer                  NOT NULL DEFAULT 0,
  "settled_price_credits" integer                  NOT NULL DEFAULT 0,
  "price_changed_at"      timestamp with time zone,
  "github_repository_id"  bigint,
  "source_path"           text,
  "last_tree_sha"         text,
  "deprecated_at"         timestamp with time zone,
  "successor_skill_id"    text,
  "created_at"            timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"            timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "skills_description_length" CHECK (((char_length(description) >= 1) AND (char_length(description) <= 1024))),
  CONSTRAINT "skills_last_tree_sha_format" CHECK ((last_tree_sha ~ '^([0-9a-f]{40}|[0-9a-f]{64})$'::text)),
  CONSTRAINT "skills_name_format" CHECK (((name ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (char_length(name) <= 64))),
  CONSTRAINT "skills_owner_name_unique" UNIQUE (owner_id, name),
  CONSTRAINT "skills_price_non_negative" CHECK ((price_credits >= 0)),
  CONSTRAINT "skills_settled_price_non_negative" CHECK ((settled_price_credits >= 0)),
  CONSTRAINT "skills_source_shape" CHECK (((github_repository_id IS NOT NULL) OR ((source_path IS NULL) AND (last_tree_sha IS NULL)))),
  "id"                    text                     NOT NULL DEFAULT private.generate_id('skll'::text),
  CONSTRAINT "skills_id_format" CHECK ((id ~ '^var_skll_[0-9A-Za-z]{14}$'::text)),
  CONSTRAINT "skills_pkey" PRIMARY KEY (id),
  CONSTRAINT "skills_successor_shape" CHECK (((successor_skill_id IS NULL) OR ((deprecated_at IS NOT NULL) AND (successor_skill_id <> id))))
);

ALTER TABLE "public"."skills"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."skills"
  ADD COLUMN "search_vector" tsvector GENERATED ALWAYS AS
    ((setweight(to_tsvector('english'::regconfig, COALESCE(name, ''::text)), 'A'::"char") || setweight(to_tsvector('english'::regconfig, COALESCE(description, ''::text)),
    'B'::"char"))) STORED;

CREATE OR REPLACE FUNCTION private.apply_skill_listing (
  arg_skill_id text,
  arg_listing  jsonb
)
  RETURNS void
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private.github_repository_full_name (
  arg_repository_id bigint
)
  RETURNS text
  LANGUAGE sql
  STABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select d.repository_full_name
  from public.github_deliveries as d
  where d.repository_id = arg_repository_id
  order by d.received_at desc
  limit 1;
$function$;

CREATE OR REPLACE FUNCTION private.reopen_github_delivery (
  arg_delivery_id text
)
  RETURNS text
  LANGUAGE sql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  update public.github_deliveries as d
  set status = 'pending',
      outcome = null,
      publisher_user_id = null,
      attempts = 0,
      locked_until = null,
      check_run_id = null,
      completed_at = null
  where d.id = arg_delivery_id
    and d.status <> 'pending'
    and exists (
      select 1
      from public.github_installations as gi
      where gi.id = d.installation_id
        and gi.removed_at is null
        and gi.suspended_at is null
    )
  returning d.id;
$function$;

CREATE OR REPLACE FUNCTION private.skill_update_price_credits (
  arg_skill_id text
)
  RETURNS integer
  LANGUAGE sql
  STABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select case
    when s.price_changed_at is null or s.price_changed_at <= now() - interval '30 days'
      then s.price_credits
    else s.settled_price_credits
  end
  from public.skills as s
  where s.id = arg_skill_id;
$function$;

CREATE OR REPLACE FUNCTION private.skill_versions_guard_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
begin
  if (to_jsonb(new) - 'status') is distinct from (to_jsonb(old) - 'status') then
    raise exception 'skill_version_immutable' using errcode = '55000';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.approve_skill_link (
  arg_request_id bigint,
  arg_user_id    uuid
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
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

  select d.id into let_delivery_id
  from public.github_deliveries as d
  where d.repository_id = let_repository_id
    and d.status <> 'pending'
  order by d.received_at desc
  limit 1;

  return private.reopen_github_delivery(let_delivery_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.claim_github_delivery (
  arg_delivery_id   text,
  arg_lease_seconds integer
)
  RETURNS TABLE (
    id                   text,
    installation_id      bigint,
    owner_id             text,
    owner_name           text,
    connected_by_user_id uuid,
    repository_id        bigint,
    repository_full_name text,
    head_sha             text,
    ref                  text,
    sender_github_id     bigint,
    sender_login         text,
    check_run_id         bigint,
    attempts             integer
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
begin
  if arg_lease_seconds is null or arg_lease_seconds < 1 then
    raise exception 'invalid_lease' using errcode = '22023';
  end if;

  return query
  with claimed as (
    update public.github_deliveries as d
    set attempts = d.attempts + 1,
        locked_until = clock_timestamp() + make_interval(secs => arg_lease_seconds)
    where d.id = arg_delivery_id
      and d.status = 'pending'
      and (d.locked_until is null or d.locked_until <= clock_timestamp())
    returning d.*
  )
  select c.id, c.installation_id, c.owner_id, o.name, gi.connected_by_user_id,
         c.repository_id, c.repository_full_name, c.head_sha, c.ref,
         c.sender_github_id, c.sender_login,
         c.check_run_id, c.attempts
  from claimed as c
  join public.owners as o on o.id = c.owner_id
  join public.github_installations as gi on gi.id = c.installation_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.decline_skill_link (
  arg_request_id bigint,
  arg_user_id    uuid
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.deprecate_missing_skills (
  arg_owner_id      text,
  arg_user_id       uuid,
  arg_repository_id bigint,
  arg_present_names text[]
)
  RETURNS SETOF text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.disconnect_skill_repository (
  arg_skill_id text,
  arg_user_id  uuid
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.new_skill_id()
  RETURNS text
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select private.generate_id('skll');
$function$;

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
      license_kind, license_spdx_id, license_file, status, tier,
      created_by_user_id, github_delivery_id
    )
    values (
      let_skill.id,
      coalesce(let_latest_number, 0) + 1,
      arg_version ->> 'bundle_hash',
      arg_version ->> 'storage_prefix',
      arg_version -> 'files',
      arg_version ->> 'skill_md_hash',
      arg_version ->> 'license_kind',
      arg_version ->> 'license_spdx_id',
      arg_version ->> 'license_file',
      arg_version ->> 'status',
      arg_version ->> 'tier',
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

CREATE OR REPLACE FUNCTION public.request_skill_link (
  arg_owner_id    text,
  arg_name        text,
  arg_delivery_id text
)
  RETURNS bigint
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.rerun_github_delivery (
  arg_check_run_id    bigint,
  arg_installation_id bigint
)
  RETURNS text
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select private.reopen_github_delivery(d.id)
  from public.github_deliveries as d
  where d.check_run_id = arg_check_run_id
    and d.installation_id = arg_installation_id;
$function$;

ALTER TABLE "public"."skill_category_assignments"
  ADD CONSTRAINT "skill_category_assignments_category_slug_fkey" FOREIGN KEY (category_slug) REFERENCES public.categories(slug);

ALTER TABLE "public"."skill_link_requests"
  ADD CONSTRAINT "skill_link_requests_decided_by_user_id_fkey" FOREIGN KEY (decided_by_user_id) REFERENCES public.users(id);

ALTER TABLE "public"."skill_link_requests"
  ADD CONSTRAINT "skill_link_requests_github_delivery_id_fkey" FOREIGN KEY (github_delivery_id) REFERENCES public.github_deliveries(id);

ALTER TABLE "public"."skill_versions"
  ADD CONSTRAINT "skill_versions_created_by_user_id_fkey" FOREIGN KEY (created_by_user_id) REFERENCES public.users(id);

ALTER TABLE "public"."skill_versions"
  ADD CONSTRAINT "skill_versions_github_delivery_id_fkey" FOREIGN KEY (github_delivery_id) REFERENCES public.github_deliveries(id);

ALTER TABLE "public"."skills"
  ADD CONSTRAINT "skills_created_by_user_id_fkey" FOREIGN KEY (created_by_user_id) REFERENCES public.users(id);

ALTER TABLE "public"."skills"
  ADD CONSTRAINT "skills_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;

CREATE INDEX skill_category_assignments_slug_idx ON public.skill_category_assignments USING btree (category_slug);

CREATE INDEX skill_link_requests_decided_by_user_id_idx ON public.skill_link_requests USING btree (decided_by_user_id);

CREATE INDEX skill_link_requests_delivery_id_idx ON public.skill_link_requests USING btree (github_delivery_id);

CREATE INDEX skill_link_requests_skill_id_idx ON public.skill_link_requests USING btree (skill_id);

CREATE INDEX skill_versions_created_by_user_id_idx ON public.skill_versions USING btree (created_by_user_id);

CREATE INDEX skill_versions_github_delivery_id_idx ON public.skill_versions USING btree (github_delivery_id);

CREATE INDEX skills_created_by_user_id_idx ON public.skills USING btree (created_by_user_id);

CREATE INDEX skills_github_repository_id_idx ON public.skills USING btree (github_repository_id)
  WHERE (github_repository_id IS NOT NULL);

CREATE INDEX skills_search_vector_idx ON public.skills USING gin (search_vector);

CREATE INDEX skills_successor_skill_id_idx ON public.skills USING btree (successor_skill_id);

CREATE TRIGGER skill_category_assignments_domain_trigger
  BEFORE INSERT OR UPDATE OF category_slug ON public.skill_category_assignments
  FOR EACH ROW
  EXECUTE FUNCTION private.check_category_domain('skill');

CREATE TRIGGER skill_versions_guard_update_trigger
  BEFORE UPDATE ON public.skill_versions
  FOR EACH ROW
  EXECUTE FUNCTION private.skill_versions_guard_update();

CREATE POLICY "skills_select_member" ON "public"."skills"
  FOR SELECT
  TO "authenticated"
  USING (public.is_member(owner_id));

COMMENT ON COLUMN "public"."skills"."search_vector" IS 'Generated from name (weight A) and description (weight B). Never written directly.';

COMMENT ON FUNCTION "public"."approve_skill_link"(bigint, uuid) IS 'Links a dashboard skill to the repository that asked, and reopens its latest push. Returns that delivery ID.';

COMMENT ON FUNCTION "public"."claim_github_delivery"(text, integer) IS 'Takes a pending GitHub delivery for one run under a lease. No row when finished or held.';

COMMENT ON FUNCTION "public"."decline_skill_link"(bigint, uuid) IS 'Declines a repository''s request to take over a dashboard skill.';

COMMENT ON FUNCTION "public"."deprecate_missing_skills"(text, uuid, bigint, text[]) IS 'Deprecates a repository''s skills that left it. Returns their names.';

COMMENT ON FUNCTION "public"."disconnect_skill_repository"(text, uuid) IS 'Hands a repository-published skill back to the dashboard.';

COMMENT ON FUNCTION "public"."new_skill_id"() IS 'A fresh skill ID, for storing a new skill''s files before its row exists.';

COMMENT ON FUNCTION "public"."publish_skill"(text, uuid, text, text, text, text, jsonb, jsonb, jsonb) IS 'Publishes one skill''s new version or listing from a push or upload, enforcing source links and version order.';

COMMENT ON FUNCTION "public"."request_skill_link"(text, text, text) IS 'Asks the owner to let a push''s repository take over a dashboard-published skill. Returns the request ID.';

COMMENT ON TABLE "public"."skill_category_assignments" IS 'Many-to-many between skills and categories, from listing.json.';

COMMENT ON TABLE "public"."skill_link_requests" IS 'A repository, through its latest push, asking to take over a dashboard-published skill. The owner approves or declines.';

COMMENT ON TABLE "public"."skill_versions" IS 'Immutable snapshots of a skill''s content, one per bundle hash change, with their file list. Only status ever changes.';

COMMENT ON TABLE "public"."skills" IS 'Skills: owner plus name. The listing, where each is published from, deprecation, and successors. Content is in skill_versions.';

GRANT EXECUTE ON FUNCTION "private"."apply_skill_listing"(text, jsonb) TO "postgres";

REVOKE ALL ON FUNCTION "private"."github_repository_full_name"(bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."github_repository_full_name"(bigint) TO "postgres";

REVOKE ALL ON FUNCTION "private"."reopen_github_delivery"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."reopen_github_delivery"(text) TO "postgres";

REVOKE ALL ON FUNCTION "private"."skill_update_price_credits"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."skill_update_price_credits"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "private"."skill_versions_guard_update"() TO "postgres";

REVOKE ALL ON FUNCTION "public"."approve_skill_link"(bigint, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."approve_skill_link"(bigint, uuid) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."claim_github_delivery"(text, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."claim_github_delivery"(text, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."decline_skill_link"(bigint, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."decline_skill_link"(bigint, uuid) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."deprecate_missing_skills"(text, uuid, bigint, text[]) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."deprecate_missing_skills"(text, uuid, bigint, text[]) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."disconnect_skill_repository"(text, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."disconnect_skill_repository"(text, uuid) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."new_skill_id"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."new_skill_id"() TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."publish_skill"(text, uuid, text, text, text, text, jsonb, jsonb, jsonb) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."publish_skill"(text, uuid, text, text, text, text, jsonb, jsonb, jsonb) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."request_skill_link"(text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."request_skill_link"(text, text, text) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."skill_category_assignments" TO "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."skill_link_requests" TO "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."skill_versions" TO "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."skills" TO "anon", "authenticated", "postgres", "service_role";

ALTER TABLE "public"."skill_category_assignments"
  ADD CONSTRAINT "skill_category_assignments_skill_id_fkey" FOREIGN KEY (skill_id) REFERENCES public.skills(id) ON DELETE CASCADE;

ALTER TABLE "public"."skill_link_requests"
  ADD CONSTRAINT "skill_link_requests_skill_id_fkey" FOREIGN KEY (skill_id) REFERENCES public.skills(id) ON DELETE CASCADE;

ALTER TABLE "public"."skill_versions"
  ADD CONSTRAINT "skill_versions_skill_id_fkey" FOREIGN KEY (skill_id) REFERENCES public.skills(id) ON DELETE CASCADE;

ALTER TABLE "public"."skills"
  ADD CONSTRAINT "skills_successor_skill_id_fkey" FOREIGN KEY (successor_skill_id) REFERENCES public.skills(id);

CREATE POLICY "skill_category_assignments_select_member" ON "public"."skill_category_assignments"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.skills s
  WHERE ((s.id = skill_category_assignments.skill_id) AND public.is_member(s.owner_id)))));

CREATE POLICY "skill_link_requests_select_member" ON "public"."skill_link_requests"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.skills s
  WHERE ((s.id = skill_link_requests.skill_id) AND public.is_member(s.owner_id)))));

CREATE POLICY "skill_versions_select_member" ON "public"."skill_versions"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.skills s
  WHERE ((s.id = skill_versions.skill_id) AND public.is_member(s.owner_id)))));
