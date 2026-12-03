SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION private.owners_guard_slug()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
begin
  if new.slug is not distinct from old.slug then
    return new;
  end if;

  if new.slug is not null
    and private.is_reserved_owner_slug(new.slug)
    and new.id not in (select private.platform_admin_owner_ids())
  then
    raise exception 'owner_slug_reserved'
      using errcode = '23514',
            detail = format('%s is reserved by Varis.', new.slug);
  end if;

  if old.slug is not null and (
    exists (
      select 1
      from public.services as s
      where s.owner_id = new.id
        and s.status <> 'draft'
    )
    or exists (select 1 from public.skills as k where k.owner_id = new.id)
  ) then
    raise exception 'owner_slug_locked'
      using errcode = '23514',
            detail = 'The slug locks once the owner publishes a skill or a service.';
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.deprecate_skill (
  arg_skill_id text,
  arg_user_id  uuid
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.skill_reviews_for_creator (
  arg_skill_id text,
  arg_user_id  uuid
)
  RETURNS TABLE (
    review_id           text,
    skill_version_id    text,
    version_number      integer,
    created_at          timestamp with time zone,
    failures            integer,
    workarounds_applied integer,
    user_exchanges      integer,
    usage_tokens        bigint,
    usage_micro_usd     bigint,
    what_works          text,
    needs_improvement   text,
    not_used            text
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_owner_id text;
begin
  select s.owner_id into let_owner_id from public.skills as s where s.id = arg_skill_id;
  if let_owner_id is null or not public.is_member(let_owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  return query
  select r.id, v.id, v.number, r.created_at, r.failures, r.workarounds_applied,
    r.user_exchanges, r.usage_tokens, r.usage_micro_usd, r.what_works,
    r.needs_improvement, r.not_used
  from public.skill_reviews as r
  join public.skill_version_installs as svi on svi.id = r.skill_version_install_id
  join public.skill_versions as v on v.id = svi.skill_version_id
  where v.skill_id = arg_skill_id
  order by r.created_at desc, r.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.skill_version_usage (
  arg_skill_id text,
  arg_user_id  uuid
)
  RETURNS TABLE (
    skill_version_id text,
    usage_count      bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_owner_id text;
begin
  select s.owner_id into let_owner_id from public.skills as s where s.id = arg_skill_id;
  if let_owner_id is null or not public.is_member(let_owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  return query
  select svi.skill_version_id, sum(svi.usage_count)::bigint
  from public.skill_version_installs as svi
  join public.skill_versions as v on v.id = svi.skill_version_id
  where v.skill_id = arg_skill_id and svi.usage_count > 0
  group by svi.skill_version_id;
end;
$function$;

COMMENT ON FUNCTION "public"."deprecate_skill"(text, uuid) IS 'Retires a dashboard-published skill: existing installs keep it, new ones can''t start.';

COMMENT ON FUNCTION "public"."skill_reviews_for_creator"(text, uuid) IS 'A skill''s reviews for its owner''s members, without the reviewing agent.';

REVOKE ALL ON FUNCTION "public"."deprecate_skill"(text, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."deprecate_skill"(text, uuid) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."skill_reviews_for_creator"(text, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."skill_reviews_for_creator"(text, uuid) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."skill_version_usage"(text, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."skill_version_usage"(text, uuid) TO "postgres", "service_role";
