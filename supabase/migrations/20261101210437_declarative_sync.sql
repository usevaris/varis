SET local check_function_bodies = off;

DROP FUNCTION "public"."admin_invocations_by_day"(uuid, integer);

CREATE OR REPLACE FUNCTION public.admin_invocations_by_day (
  arg_user_id uuid,
  arg_days    integer
)
  RETURNS TABLE (
    day                        date,
    total                      bigint,
    success                    bigint,
    failed                     bigint,
    processing                 bigint,
    provider_error             bigint,
    timeout                    bigint,
    schema_violation           bigint,
    gateway_error              bigint,
    provider_stopped_reporting bigint,
    deadline_exceeded          bigint,
    output_too_large           bigint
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
$function$;

REVOKE ALL ON FUNCTION "public"."admin_invocations_by_day"(uuid, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_invocations_by_day"(uuid, integer) TO "postgres", "service_role";
