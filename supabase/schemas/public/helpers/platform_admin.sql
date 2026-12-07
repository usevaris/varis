-- The admin portal's reads: platform-wide figures for /a/admin.
--
-- THE DATABASE IS THE GATE. Every admin_ function takes the acting user
-- explicitly and checks it against private.platform_admins before reading
-- anything, because the caller runs as service_role with no session, so
-- auth.uid() is null here. The server derives arg_user_id from the verified
-- session, never from a request. The page's layout check only redirects; a
-- layout and its page render in parallel, so it can't stop a page fetching.
--
-- service_role only, like platform_position: these figures cross every
-- owner, so there is no membership to check. Grants live in
-- configs/001_function_grants.sql and policies/000_grants.sql.
--
-- "Admin owners" are every owner with a member in private.platform_admins.
-- They are left out of the proof points: the founder calling his own services
-- proves nothing.
--
-- "Has published" means a services row with published_at set. publish_service
-- sets it on every publish; update_service also sets it on every change that
-- writes, whatever the status. A dashboard draft inserted from the browser
-- leaves it null until one of those runs.
--
-- Days and weeks are UTC. Weeks start on Monday (date_trunc's ISO week).
--
-- Every column reference is qualified. RETURNS TABLE turns each output name
-- into a plpgsql variable, so an unqualified column of the same name raises
-- an ambiguity error at runtime rather than at creation (see
-- publish_service.sql).
--
-- plpgsql throughout, because private.platform_admins loads after this file
-- and a plpgsql body isn't resolved until it runs.

-- True when the user is a platform admin. False, never an error, for anyone
-- else, including a null user. The layout calls this to decide whether to
-- redirect.
create or replace function public.is_platform_admin (arg_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
begin
  return arg_user_id is not null
    and exists (
      select 1
      from private.platform_admins as a
      where a.user_id = arg_user_id
    );
end;
$$;

-- Raises unless the user is a platform admin. The first line of every admin_
-- function.
create or replace function private.require_platform_admin (arg_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
begin
  if not public.is_platform_admin(arg_user_id) then
    raise exception 'not a platform admin' using errcode = '42501';
  end if;
end;
$$;

-- Owners with a member who is a platform admin.
create or replace function private.platform_admin_owner_ids ()
returns setof text
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
begin
  return query
  select distinct m.owner_id
  from public.members as m
  join private.platform_admins as a on a.user_id = m.user_id;
end;
$$;

-- Settled, unreversed spend: one row per invocation charge or skill charge
-- that settled and has no reversal pointing at it. invocation_id is null on
-- a skill charge, so per-service figures, which join invocations, leave
-- skills out. A charge's credits are negative, so spend_credits is their
-- negation, and positive.
create or replace function private.settled_unreversed_spend ()
returns table (owner_id text, invocation_id text, spend_credits bigint)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
begin
  return query
  select t.owner_id, t.invocation_id, (-t.credits)::bigint
  from public.transactions as t
  where t.transaction_type in ('invocation', 'skill_charge')
    and t.status = 'settled'
    and not exists (
      select 1
      from public.transactions as r
      where r.transaction_type = 'reversal'
        and r.parent_transaction_id = t.id
    );
end;
$$;

-- The headline figures and the three proof points from "What the next stretch
-- has to prove" in .docs/project.md. One row.
--
--   outside_spend_credits  Proof point 1. Spend, on calls and skills, by
--                          owners that aren't admin owners and have never
--                          published a service or a skill.
--   outside_spenders       The distinct owners behind it.
--   outside_paid_spend_credits
--                          The same spend less the grants those owners were
--                          given, owner by owner and never below zero: what
--                          they spent of money they put in themselves.
--   independent_services   Proof point 2. Published services not owned by an
--                          admin owner, with at least one successful call
--                          from another owner.
--   self_serve_publishes   Proof point 3. Published services whose publisher
--                          isn't a platform admin.
--   topups_total           Settled top-ups by anyone, and their credits.
--   topups_by_others       Settled top-ups on owners that aren't admin
--                          owners, and their credits. The first one makes the
--                          open decision on booking unspent credits blocking.
create or replace function public.admin_overview (arg_user_id uuid)
returns table (
  users_total bigint,
  signups_7d bigint,
  agents_active bigint,
  services_published bigint,
  invocations_30d bigint,
  invocations_success_30d bigint,
  invocations_failed_30d bigint,
  outside_spend_credits bigint,
  outside_spenders bigint,
  outside_paid_spend_credits bigint,
  independent_services bigint,
  self_serve_publishes bigint,
  topups_total bigint,
  topups_total_credits bigint,
  topups_by_others bigint,
  topups_by_others_credits bigint
)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_admin_owner_ids text[];
  let_outside_spend bigint;
  let_outside_spenders bigint;
  let_outside_paid_spend bigint;
begin
  perform private.require_platform_admin(arg_user_id);

  select coalesce(array_agg(a.owner_id), '{}')
  into let_admin_owner_ids
  from private.platform_admin_owner_ids() as a (owner_id);

  with outside as (
    select sp.owner_id, sum(sp.spend_credits) as spend_credits
    from private.settled_unreversed_spend() as sp
    where not (sp.owner_id = any (let_admin_owner_ids))
      and not exists (
        select 1
        from public.services as s
        where s.owner_id = sp.owner_id
          and s.published_at is not null
      )
      and not exists (
        select 1
        from public.skills as sk
        where sk.owner_id = sp.owner_id
      )
    group by sp.owner_id
  )
  select
    coalesce(sum(o.spend_credits), 0)::bigint,
    count(*),
    coalesce(sum(greatest(0, o.spend_credits - coalesce(g.credits, 0))), 0)::bigint
  into let_outside_spend, let_outside_spenders, let_outside_paid_spend
  from outside as o
  left join lateral (
    select sum(t.credits) as credits
    from public.transactions as t
    where t.owner_id = o.owner_id
      and t.transaction_type = 'grant'
  ) as g on true;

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
    let_outside_paid_spend,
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
$$;

-- Sign-ups per UTC week, newest first, one row per week including empty
-- ones. arg_weeks is clamped to 1 to 104.
create or replace function public.admin_signups_by_week (
  arg_user_id uuid,
  arg_weeks integer
)
returns table (week_start date, signups bigint)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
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
$$;

-- The newest sign-ups, one row per user, with what their owner has done.
-- Users reach owners through members, one membership per user in the MVP.
-- arg_limit is clamped to 1 to 200.
create or replace function public.admin_recent_signups (
  arg_user_id uuid,
  arg_limit integer
)
returns table (
  user_id uuid,
  email text,
  first_name text,
  last_name text,
  created_at timestamptz,
  signup_utm_source text,
  signup_utm_medium text,
  signup_utm_campaign text,
  owner_id text,
  active_agents bigint,
  published_services bigint,
  spent_credits bigint,
  topped_up_credits bigint
)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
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
$$;

-- Invocations per UTC day by outcome, newest first, one row per day
-- including empty ones. arg_days is clamped to 1 to 365.
create or replace function public.admin_invocations_by_day (
  arg_user_id uuid,
  arg_days integer
)
returns table (
  day date,
  total bigint,
  success bigint,
  failed bigint,
  processing bigint,
  provider_error bigint,
  timeout bigint,
  schema_violation bigint,
  gateway_error bigint,
  provider_stopped_reporting bigint,
  deadline_exceeded bigint,
  output_too_large bigint
)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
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
    count(c.bucket) filter (where c.call_failure = 'schema_violation'),
    count(c.bucket) filter (where c.call_failure = 'gateway_error'),
    count(c.bucket) filter (where c.call_failure = 'provider_stopped_reporting'),
    count(c.bucket) filter (where c.call_failure = 'deadline_exceeded'),
    count(c.bucket) filter (where c.call_failure = 'output_too_large')
  from buckets as b
  left join calls as c on c.bucket = b.bucket
  group by b.bucket
  order by b.bucket desc;
end;
$$;

-- Services called in the last arg_days days, busiest first, then by name.
-- distinct_consumers counts calling owners other than the provider.
-- spend_credits is settled, unreversed spend on calls made in the window.
-- arg_days is clamped to 1 to 365, arg_limit to 1 to 100.
create or replace function public.admin_top_services (
  arg_user_id uuid,
  arg_days integer,
  arg_limit integer
)
returns table (
  service_id text,
  name text,
  slug text,
  status text,
  owner_name text,
  is_admin_owned boolean,
  calls bigint,
  success bigint,
  failed bigint,
  distinct_consumers bigint,
  spend_credits bigint
)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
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
$$;

-- platform_position, behind the admin check. Same columns, same figures;
-- platform_position itself stays service_role only and unchanged.
create or replace function public.admin_platform_position (
  arg_user_id uuid,
  arg_stripe_balance_credits bigint
)
returns table (
  customer_credits bigint,
  provider_earnings_credits bigint,
  liabilities_credits bigint,
  equity_credits bigint,
  fees_earned_credits bigint,
  withdrawn_credits bigint,
  withdrawable_credits bigint
)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
begin
  perform private.require_platform_admin(arg_user_id);

  return query
  select * from public.platform_position(arg_stripe_balance_credits);
end;
$$;
