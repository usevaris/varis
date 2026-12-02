SET local check_function_bodies = off;

CREATE TABLE "private"."reports" (
  "subject_id"  text                     NOT NULL,
  "agent_id"    text                     NOT NULL,
  "reason"      text                     NOT NULL,
  "details"     text                     NOT NULL,
  "resolved_at" timestamp with time zone,
  "created_at"  timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "reports_details_length" CHECK (((char_length(details) >= 1) AND (char_length(details) <= 2000))),
  CONSTRAINT "reports_reason_known" CHECK ((reason = ANY (ARRAY['abuse'::text, 'security'::text, 'overreach'::text, 'other'::text]))),
  CONSTRAINT "reports_subject_id_format" CHECK ((subject_id ~ '^var_(skvr|skll|serv)_[0-9A-Za-z]{14}$'::text)),
  "id"          text                     NOT NULL DEFAULT private.generate_id('rprt'::text),
  CONSTRAINT "reports_id_format" CHECK ((id ~ '^var_rprt_[0-9A-Za-z]{14}$'::text)),
  CONSTRAINT "reports_pkey" PRIMARY KEY (id)
);

ALTER TABLE "private"."reports"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."skill_reviews" (
  "skill_version_install_id" text                     NOT NULL,
  "usage_tokens"             bigint,
  "usage_micro_usd"          bigint,
  "failures"                 integer                  NOT NULL,
  "workarounds_applied"      integer                  NOT NULL,
  "user_exchanges"           integer                  NOT NULL,
  "what_works"               text,
  "needs_improvement"        text,
  "not_used"                 text,
  "created_at"               timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "skill_reviews_failures_non_negative" CHECK ((failures >= 0)),
  CONSTRAINT "skill_reviews_needs_improvement_length" CHECK ((char_length(needs_improvement) <= 2000)),
  CONSTRAINT "skill_reviews_not_used_length" CHECK ((char_length(not_used) <= 2000)),
  CONSTRAINT "skill_reviews_one_per_delivery" UNIQUE (skill_version_install_id),
  CONSTRAINT "skill_reviews_usage_micro_usd_non_negative" CHECK ((usage_micro_usd >= 0)),
  CONSTRAINT "skill_reviews_usage_tokens_non_negative" CHECK ((usage_tokens >= 0)),
  CONSTRAINT "skill_reviews_user_exchanges_non_negative" CHECK ((user_exchanges >= 0)),
  CONSTRAINT "skill_reviews_what_works_length" CHECK ((char_length(what_works) <= 2000)),
  CONSTRAINT "skill_reviews_workarounds_non_negative" CHECK ((workarounds_applied >= 0)),
  "id"                       text                     NOT NULL DEFAULT private.generate_id('srvw'::text),
  CONSTRAINT "skill_reviews_id_format" CHECK ((id ~ '^var_srvw_[0-9A-Za-z]{14}$'::text)),
  CONSTRAINT "skill_reviews_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."skill_reviews"
  ENABLE ROW LEVEL SECURITY;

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
$function$;

CREATE OR REPLACE FUNCTION public.review_skill (
  arg_agent_id            text,
  arg_fingerprint         text,
  arg_failures            integer,
  arg_workarounds_applied integer,
  arg_user_exchanges      integer,
  arg_usage_tokens        bigint  DEFAULT NULL::bigint,
  arg_usage_micro_usd     bigint  DEFAULT NULL::bigint,
  arg_what_works          text    DEFAULT NULL::text,
  arg_needs_improvement   text    DEFAULT NULL::text,
  arg_not_used            text    DEFAULT NULL::text
)
  RETURNS TABLE (
    review_id        text,
    skill_version_id text
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_install public.skill_installs;
  let_delivery public.skill_version_installs;
  let_review_id text;
begin
  select * into let_install from public.skill_installs as si where si.fingerprint = arg_fingerprint;
  if not found then
    raise exception 'install_not_found' using errcode = 'P0002';
  end if;
  if let_install.agent_id <> arg_agent_id then
    raise exception 'fingerprint_mismatch' using errcode = '42501';
  end if;

  if exists (
    select 1
    from public.skills as s
    join public.agents as a on a.id = arg_agent_id
    where s.id = let_install.skill_id and s.owner_id = a.owner_id
  ) then
    raise exception 'own_skill' using errcode = '42501';
  end if;

  select * into let_delivery
  from public.skill_version_installs as svi
  where svi.fingerprint = arg_fingerprint
  order by svi.delivered_at desc
  limit 1;

  begin
    insert into public.skill_reviews (
      skill_version_install_id, usage_tokens, usage_micro_usd, failures,
      workarounds_applied, user_exchanges, what_works, needs_improvement, not_used
    )
    values (
      let_delivery.id, arg_usage_tokens, arg_usage_micro_usd, arg_failures,
      arg_workarounds_applied, arg_user_exchanges,
      nullif(trim(arg_what_works), ''), nullif(trim(arg_needs_improvement), ''), nullif(trim(arg_not_used), '')
    )
    returning id into let_review_id;
  exception when unique_violation then
    raise exception 'already_reviewed' using errcode = '23505';
  end;

  return query select let_review_id, let_delivery.skill_version_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.search_skills (
  arg_query    text    DEFAULT NULL::text,
  arg_agent_id text    DEFAULT NULL::text,
  arg_limit    integer DEFAULT 10,
  arg_skill_id text    DEFAULT NULL::text
)
  RETURNS TABLE (
    id                  text,
    handle              text,
    name                text,
    description         text,
    owner_name          text,
    price_credits       integer,
    version_number      integer,
    licence             text,
    categories          text[],
    in_agent_categories boolean,
    rank                real
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.submit_report (
  arg_agent_id   text,
  arg_subject_id text,
  arg_reason     text,
  arg_details    text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_exists boolean;
  let_report_id text;
begin
  let_exists := case split_part(arg_subject_id, '_', 2)
    when 'skvr' then exists (select 1 from public.skill_versions as v where v.id = arg_subject_id)
    when 'skll' then exists (select 1 from public.skills as s where s.id = arg_subject_id)
    when 'serv' then exists (select 1 from public.services as s where s.id = arg_subject_id)
    else false
  end;
  if not let_exists then
    raise exception 'subject_not_found' using errcode = 'P0002';
  end if;

  insert into private.reports (subject_id, agent_id, reason, details)
  values (arg_subject_id, arg_agent_id, arg_reason, trim(arg_details))
  returning id into let_report_id;

  return let_report_id;
end;
$function$;

ALTER TABLE "private"."reports"
  ADD CONSTRAINT "reports_agent_id_fkey" FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE RESTRICT;

ALTER TABLE "public"."skill_reviews"
  ADD CONSTRAINT "skill_reviews_skill_version_install_id_fkey" FOREIGN KEY (skill_version_install_id) REFERENCES public.skill_version_installs(id) ON DELETE RESTRICT;

CREATE INDEX reports_open_idx ON private.reports USING btree (created_at)
  WHERE (resolved_at IS NULL);

COMMENT ON TABLE "private"."reports" IS 'Agents'' reports of skills, versions, and services, for manual triage. Written by public.submit_report only.';

COMMENT ON TABLE "public"."skill_reviews" IS 'An agent''s review of the skill version it has: objective usage, public; a subjective summary, for the creator only.';

REVOKE ALL ON FUNCTION "public"."review_skill"(text, text, integer, integer, integer, bigint, bigint, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."review_skill"(text, text, integer, integer, integer, bigint, bigint, text, text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."search_skills"(text, text, integer, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."search_skills"(text, text, integer, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."submit_report"(text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."submit_report"(text, text, text, text) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "private"."reports" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."skill_reviews" TO "anon", "authenticated", "postgres", "service_role";
