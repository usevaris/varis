SET local check_function_bodies = off;

CREATE EXTENSION "pg_cron";

CREATE OR REPLACE FUNCTION public.expire_stale_invocations (
  arg_older_than interval DEFAULT '00:05:00'::interval
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_count integer;
begin
  with let_expired as (
    update public.invocations
    set status = 'failed',
        failure_reason = 'timeout',
        completed_at = now()
    where status = 'processing'
      and created_at < now() - arg_older_than
    returning id
  )
  select count(*) into let_count from let_expired;

  update public.transactions
  set status = 'failed',
      completed_at = now()
  where status = 'hold'
    and transaction_type = 'invocation'
    and held_at < now() - arg_older_than;

  return let_count;
end;
$function$;

COMMENT ON EXTENSION "pg_cron" IS 'Job scheduler for PostgreSQL';
