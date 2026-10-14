SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION private.user_names (
  arg_metadata jsonb,
  OUT          first_name text,
  OUT          last_name text
)
  RETURNS record
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'pg_catalog'
  AS $function$
  with explicit as (
    select
      nullif(trim(arg_metadata ->> 'first_name'), '') as first_name,
      nullif(trim(arg_metadata ->> 'last_name'), '') as last_name
  ),
  github as (
    select
      regexp_replace(
        coalesce(
          nullif(trim(arg_metadata ->> 'full_name'), ''),
          nullif(trim(arg_metadata ->> 'name'), '')
        ),
        '\s+', ' ', 'g'
      ) as full_name,
      coalesce(
        nullif(trim(arg_metadata ->> 'user_name'), ''),
        nullif(trim(arg_metadata ->> 'preferred_username'), '')
      ) as username
  )
  select
    case
      when e.first_name is not null or e.last_name is not null
        then e.first_name
      when g.full_name is not null
        then split_part(g.full_name, ' ', 1)
      else g.username
    end,
    case
      when e.first_name is not null or e.last_name is not null
        then e.last_name
      else nullif(
        substr(g.full_name, length(split_part(g.full_name, ' ', 1)) + 2),
        ''
      )
    end
  from explicit e, github g;
$function$;

COMMENT ON FUNCTION "private"."user_names"(jsonb) IS 'First and last name from user metadata: first_name and last_name when set, else full_name or name split at the first space, else the GitHub username as the first name.';
