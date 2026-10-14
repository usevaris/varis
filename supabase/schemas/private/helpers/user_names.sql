-- user_names: first and last name from auth user metadata.
--
-- The email form and the settings profile pane write first_name and
-- last_name, and those win whenever either is set. GitHub sends neither, only
-- full_name (and name, the same value), so without them the full name is
-- split at the first space: "Ada King Lovelace" is first "Ada", last "King
-- Lovelace". A one-word name is a first name with a null last name. A GitHub
-- account with no name falls back to its username (user_name, or
-- preferred_username) as the first name. Nothing at all is two nulls.
--
-- Shared by handle_new_user and handle_user_updated. GitHub rewrites the
-- metadata on every sign-in, so the update trigger has to split the same way
-- or it would null the names.

create function private.user_names(
  arg_metadata jsonb,
  out first_name text,
  out last_name text
)
language sql
immutable
set search_path = pg_catalog
as $$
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
$$;

comment on function private.user_names(jsonb) is
  'First and last name from user metadata: first_name and last_name when set, else full_name or name split at the first space, else the GitHub username as the first name.';
