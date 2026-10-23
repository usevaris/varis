SET local check_function_bodies = off;

CREATE TABLE "private"."platform_admins" (
  "user_id"    uuid                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "platform_admins_pkey" PRIMARY KEY (user_id)
);

ALTER TABLE "private"."platform_admins"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.platform_admin_owner_ids()
  RETURNS SETOF text
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
begin
  return query
  select distinct m.owner_id
  from public.members as m
  join private.platform_admins as a on a.user_id = m.user_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.require_platform_admin (
  arg_user_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
begin
  if not public.is_platform_admin(arg_user_id) then
    raise exception 'not a platform admin' using errcode = '42501';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION private.settled_unreversed_spend()
  RETURNS TABLE (
    owner_id      text,
    invocation_id text,
    spend_credits bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
begin
  return query
  select t.owner_id, t.invocation_id, (-t.credits)::bigint
  from public.transactions as t
  where t.transaction_type = 'invocation'
    and t.status = 'settled'
    and not exists (
      select 1
      from public.transactions as r
      where r.transaction_type = 'reversal'
        and r.parent_transaction_id = t.id
    );
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_invocations_by_day (
  arg_user_id uuid,
  arg_days    integer
)
  RETURNS TABLE (
    day              date,
    total            bigint,
    success          bigint,
    failed           bigint,
    processing       bigint,
    provider_error   bigint,
    timeout          bigint,
    schema_violation bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_days integer := least(greatest(arg_days, 1), 365);
  let_today date := (now() at time zone 'utc')::date;
begin
  perform private.require_platform_admin(arg_user_id);

  return query
  with buckets as (
    select (let_today - g.offset_days) as bucket
    from generate_series(0, let_days - 1) as g (offset_days)
  ),
  calls as (
    select (i.created_at at time zone 'utc')::date as bucket,
      i.status as call_status,
      i.failure_reason as call_failure
    from public.invocations as i
    where (i.created_at at time zone 'utc')::date > let_today - let_days
  )
  select
    b.bucket,
    count(c.bucket),
    count(c.bucket) filter (where c.call_status = 'success'),
    count(c.bucket) filter (where c.call_status = 'failed'),
    count(c.bucket) filter (where c.call_status = 'processing'),
    count(c.bucket) filter (where c.call_failure = 'provider_error'),
    count(c.bucket) filter (where c.call_failure = 'timeout'),
    count(c.bucket) filter (where c.call_failure = 'schema_violation')
  from buckets as b
  left join calls as c on c.bucket = b.bucket
  group by b.bucket
  order by b.bucket desc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_overview (
  arg_user_id uuid
)
  RETURNS TABLE (
    users_total              bigint,
    signups_7d               bigint,
    waitlist_total           bigint,
    waitlist_7d              bigint,
    agents_active            bigint,
    services_published       bigint,
    invocations_30d          bigint,
    invocations_success_30d  bigint,
    invocations_failed_30d   bigint,
    outside_spend_credits    bigint,
    outside_spenders         bigint,
    independent_services     bigint,
    self_serve_publishes     bigint,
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
    (select count(*) from private.waitlist as w),
    (select count(*) from private.waitlist as w
      where w.created_at >= now() - interval '7 days'),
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
        and t.status = 'settled'
        and not (t.owner_id = any (let_admin_owner_ids))),
    (select coalesce(sum(t.credits), 0)::bigint from public.transactions as t
      where t.transaction_type = 'topup'
        and t.status = 'settled'
        and not (t.owner_id = any (let_admin_owner_ids)));
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_platform_position (
  arg_user_id              uuid,
  arg_stripe_balance_cents bigint
)
  RETURNS TABLE (
    customer_credits_cents  bigint,
    provider_earnings_cents bigint,
    liabilities_cents       bigint,
    equity_cents            bigint,
    fees_earned_cents       bigint,
    withdrawn_cents         bigint,
    withdrawable_cents      bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
begin
  perform private.require_platform_admin(arg_user_id);

  return query
  select * from public.platform_position(arg_stripe_balance_cents);
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_recent_signups (
  arg_user_id uuid,
  arg_limit   integer
)
  RETURNS TABLE (
    user_id             uuid,
    email               text,
    first_name          text,
    last_name           text,
    created_at          timestamp with time zone,
    signup_utm_source   text,
    signup_utm_medium   text,
    signup_utm_campaign text,
    owner_id            text,
    active_agents       bigint,
    published_services  bigint,
    spent_credits       bigint,
    topped_up_credits   bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_limit integer := least(greatest(arg_limit, 1), 200);
begin
  perform private.require_platform_admin(arg_user_id);

  return query
  with recent as (
    select u.*
    from public.users as u
    order by u.created_at desc, u.id
    limit let_limit
  ),
  spend_by_owner as (
    select sp.owner_id as spender_id, sum(sp.spend_credits) as credits
    from private.settled_unreversed_spend() as sp
    group by sp.owner_id
  )
  select
    r.id,
    r.email,
    r.first_name,
    r.last_name,
    r.created_at,
    r.signup_utm_source,
    r.signup_utm_medium,
    r.signup_utm_campaign,
    m.owner_id,
    (select count(*) from public.agents as ag
      where ag.owner_id = m.owner_id and ag.revoked_at is null),
    (select count(*) from public.services as s
      where s.owner_id = m.owner_id and s.status = 'published'),
    coalesce(sbo.credits, 0)::bigint,
    (select coalesce(sum(t.credits), 0)::bigint from public.transactions as t
      where t.owner_id = m.owner_id
        and t.transaction_type = 'topup'
        and t.status = 'settled')
  from recent as r
  left join public.members as m on m.user_id = r.id
  left join spend_by_owner as sbo on sbo.spender_id = m.owner_id
  order by r.created_at desc, r.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_signups_by_week (
  arg_user_id uuid,
  arg_weeks   integer
)
  RETURNS TABLE (
    week_start     date,
    signups        bigint,
    waitlist_joins bigint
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
  ),
  waitlist_weeks as (
    select date_trunc('week', w.created_at at time zone 'utc')::date as bucket,
      count(*) as joined
    from private.waitlist as w
    where w.created_at at time zone 'utc' >= let_this_week - make_interval(weeks => let_weeks - 1)
    group by 1
  )
  select
    b.bucket,
    coalesce(uw.joined, 0)::bigint,
    coalesce(ww.joined, 0)::bigint
  from buckets as b
  left join user_weeks as uw on uw.bucket = b.bucket
  left join waitlist_weeks as ww on ww.bucket = b.bucket
  order by b.bucket desc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_top_services (
  arg_user_id uuid,
  arg_days    integer,
  arg_limit   integer
)
  RETURNS TABLE (
    service_id         text,
    name               text,
    slug               text,
    status             text,
    owner_name         text,
    is_admin_owned     boolean,
    calls              bigint,
    success            bigint,
    failed             bigint,
    distinct_consumers bigint,
    spend_credits      bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_since timestamptz := now() - make_interval(days => least(greatest(arg_days, 1), 365));
  let_limit integer := least(greatest(arg_limit, 1), 100);
begin
  perform private.require_platform_admin(arg_user_id);

  return query
  with per_service as (
    select
      i.service_id as called_service_id,
      count(*) as call_count,
      count(*) filter (where i.status = 'success') as success_count,
      count(*) filter (where i.status = 'failed') as failed_count,
      count(distinct i.agent_owner_id)
        filter (where i.agent_owner_id <> i.provider_owner_id) as consumer_count
    from public.invocations as i
    where i.created_at >= let_since
    group by i.service_id
  ),
  spend_by_service as (
    select i.service_id as spent_service_id, sum(sp.spend_credits) as credits
    from private.settled_unreversed_spend() as sp
    join public.invocations as i on i.id = sp.invocation_id
    where i.created_at >= let_since
    group by i.service_id
  )
  select
    s.id,
    s.name,
    s.slug,
    s.status,
    o.name,
    exists (
      select 1
      from private.platform_admin_owner_ids() as a (owner_id)
      where a.owner_id = s.owner_id
    ),
    ps.call_count,
    ps.success_count,
    ps.failed_count,
    ps.consumer_count,
    coalesce(sbs.credits, 0)::bigint
  from per_service as ps
  join public.services as s on s.id = ps.called_service_id
  join public.owners as o on o.id = s.owner_id
  left join spend_by_service as sbs on sbs.spent_service_id = s.id
  order by ps.call_count desc, s.name asc, s.id
  limit let_limit;
end;
$function$;

CREATE OR REPLACE FUNCTION public.is_platform_admin (
  arg_user_id uuid
)
  RETURNS boolean
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
begin
  return arg_user_id is not null
    and exists (
      select 1
      from private.platform_admins as a
      where a.user_id = arg_user_id
    );
end;
$function$;

ALTER TABLE "private"."platform_admins"
  ADD CONSTRAINT "platform_admins_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

COMMENT ON TABLE "private"."platform_admins" IS 'Users who may read platform-wide figures. Added by hand; read only by the admin functions.';

REVOKE ALL ON FUNCTION "private"."platform_admin_owner_ids"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."platform_admin_owner_ids"() TO "postgres";

REVOKE ALL ON FUNCTION "private"."require_platform_admin"(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."require_platform_admin"(uuid) TO "postgres";

REVOKE ALL ON FUNCTION "private"."settled_unreversed_spend"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."settled_unreversed_spend"() TO "postgres";

REVOKE ALL ON FUNCTION "public"."admin_invocations_by_day"(uuid, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_invocations_by_day"(uuid, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."admin_overview"(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_overview"(uuid) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."admin_platform_position"(uuid, bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_platform_position"(uuid, bigint) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."admin_recent_signups"(uuid, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_recent_signups"(uuid, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."admin_signups_by_week"(uuid, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_signups_by_week"(uuid, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."admin_top_services"(uuid, integer, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_top_services"(uuid, integer, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."is_platform_admin"(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."is_platform_admin"(uuid) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "private"."platform_admins" TO "postgres";
