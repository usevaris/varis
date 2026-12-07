SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.record_github_scan (
  arg_installation_id      bigint,
  arg_repository_id        bigint,
  arg_repository_full_name text,
  arg_head_sha             text,
  arg_ref                  text,
  arg_sender_github_id     bigint,
  arg_sender_login         text,
  arg_publisher_user_id    uuid
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_owner_id text;
  let_delivery_id text := format('scan-%s-%s-%s', arg_installation_id, arg_repository_id, arg_head_sha);
begin
  select gi.owner_id into let_owner_id
  from public.github_installations as gi
  where gi.id = arg_installation_id
    and gi.removed_at is null
    and gi.suspended_at is null;
  if let_owner_id is null then
    return null;
  end if;

  insert into public.github_deliveries (
    id, installation_id, owner_id, repository_id, repository_full_name,
    head_sha, ref, sender_github_id, sender_login, publisher_user_id,
    status, outcome, completed_at
  )
  values (
    let_delivery_id, arg_installation_id, let_owner_id, arg_repository_id,
    arg_repository_full_name, arg_head_sha, arg_ref, arg_sender_github_id,
    arg_sender_login, arg_publisher_user_id, 'done', 'accepted', now()
  )
  on conflict (id) do nothing;

  return let_delivery_id;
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
  order by r.created_at desc, v.number desc, r.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.stale_skill_uploads (
  arg_limit integer DEFAULT 1000
)
  RETURNS SETOF text
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'storage', 'pg_temp'
  AS $function$
  select o.name
  from storage.objects as o
  where o.bucket_id = 'skills'
    and o.name like 'uploads/%'
    and o.created_at < now() - interval '24 hours'
  order by o.created_at
  limit greatest(arg_limit, 0);
$function$;

COMMENT ON FUNCTION "public"."record_github_scan"(bigint, bigint, text, text, text, bigint, text, uuid) IS 'Records a connect-time scan of a repository as a finished push, for a link request to point at.';

COMMENT ON FUNCTION "public"."stale_skill_uploads"(integer) IS 'Staged skill upload files older than 24 hours, for the pruning job to delete.';

REVOKE ALL ON FUNCTION "public"."record_github_scan"(bigint, bigint, text, text, text, bigint, text, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."record_github_scan"(bigint, bigint, text, text, text, bigint, text, uuid) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."stale_skill_uploads"(integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."stale_skill_uploads"(integer) TO "postgres", "service_role";

SELECT
  cron.schedule_in_database('prune-skill-uploads', '41 * * * *', 'select private.call_job(''prune-skill-uploads'') where exists (select 1 from public.stale_skill_uploads(1))',
  'postgres', NULL, true);
