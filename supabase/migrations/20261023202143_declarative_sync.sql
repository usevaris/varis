SET local check_function_bodies = off;

DROP FUNCTION "public"."admin_overview"(uuid);

DROP FUNCTION "public"."admin_signups_by_week"(uuid, integer);

CREATE OR REPLACE FUNCTION public.admin_overview (
  arg_user_id uuid
)
  RETURNS TABLE (
    users_total              bigint,
    signups_7d               bigint,
    agents_active            bigint,
    services_published       bigint,
    invocations_30d          bigint,
    invocations_success_30d  bigint,
    invocations_failed_30d   bigint,
    outside_spend_credits    bigint,
    outside_spenders         bigint,
    independent_services     bigint,
    self_serve_publishes     bigint,
    topups_total             bigint,
    topups_total_credits     bigint,
    topups_by_others         bigint,
    topups_by_others_credits bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_admin_owner_ids text[];
  let_outside_spend bigint;
  let_outside_spenders bigint;
begin
  perform private.require_platform_admin(arg_user_id);

  select coalesce(array_agg(a.owner_id), '{}')
  into let_admin_owner_ids
  from private.platform_admin_owner_ids() as a (owner_id);

  select coalesce(sum(sp.spend_credits), 0)::bigint, count(distinct sp.owner_id)
  into let_outside_spend, let_outside_spenders
  from private.settled_unreversed_spend() as sp
  where not (sp.owner_id = any (let_admin_owner_ids))
    and not exists (
      select 1
      from public.services as s
      where s.owner_id = sp.owner_id
        and s.published_at is not null
    );

  return query
  select
    (select count(*) from public.users as u),
    (select count(*) from public.users as u
      where u.created_at >= now() - interval '7 days'),
    (select count(*) from public.agents as ag where ag.revoked_at is null),
    (select count(*) from public.services as s where s.status = 'published'),
    (select count(*) from public.invocations as i
      where i.created_at >= now() - interval '30 days'),
    (select count(*) from public.invocations as i
      where i.created_at >= now() - interval '30 days'
        and i.status = 'success'),
    (select count(*) from public.invocations as i
      where i.created_at >= now() - interval '30 days'
        and i.status = 'failed'),
    let_outside_spend,
    let_outside_spenders,
    (select count(*) from public.services as s
      where s.status = 'published'
        and not (s.owner_id = any (let_admin_owner_ids))
        and exists (
          select 1
          from public.invocations as i
          where i.service_id = s.id
            and i.status = 'success'
            and i.agent_owner_id <> i.provider_owner_id
        )),
    (select count(*) from public.services as s
      where s.published_at is not null
        and not exists (
          select 1
          from private.platform_admins as a
          where a.user_id = s.created_by_user_id
        )),
    (select count(*) from public.transactions as t
      where t.transaction_type = 'topup'
        and t.status = 'settled'),
    (select coalesce(sum(t.credits), 0)::bigint from public.transactions as t
      where t.transaction_type = 'topup'
        and t.status = 'settled'),
    (select count(*) from public.transactions as t
      where t.transaction_type = 'topup'
        and t.status = 'settled'
        and not (t.owner_id = any (let_admin_owner_ids))),
    (select coalesce(sum(t.credits), 0)::bigint from public.transactions as t
      where t.transaction_type = 'topup'
        and t.status = 'settled'
        and not (t.owner_id = any (let_admin_owner_ids)));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_signups_by_week (
  arg_user_id uuid,
  arg_weeks   integer
)
  RETURNS TABLE (
    week_start date,
    signups    bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_weeks integer := least(greatest(arg_weeks, 1), 104);
  let_this_week timestamp := date_trunc('week', now() at time zone 'utc');
begin
  perform private.require_platform_admin(arg_user_id);

  return query
  with buckets as (
    select b.bucket::date as bucket
    from generate_series(
      let_this_week - make_interval(weeks => let_weeks - 1),
      let_this_week,
      interval '1 week'
    ) as b (bucket)
  ),
  user_weeks as (
    select date_trunc('week', u.created_at at time zone 'utc')::date as bucket,
      count(*) as joined
    from public.users as u
    where u.created_at at time zone 'utc' >= let_this_week - make_interval(weeks => let_weeks - 1)
    group by 1
  )
  select
    b.bucket,
    coalesce(uw.joined, 0)::bigint
  from buckets as b
  left join user_weeks as uw on uw.bucket = b.bucket
  order by b.bucket desc;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."admin_overview"(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_overview"(uuid) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."admin_signups_by_week"(uuid, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_signups_by_week"(uuid, integer) TO "postgres", "service_role";
