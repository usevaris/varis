SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION private.fee_credits (
  arg_gross_credits integer
)
  RETURNS integer
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select greatest(
    0,
    least(
      arg_gross_credits,
      (arg_gross_credits::bigint * 10 / 100)::integer
    )
  );
$function$;
