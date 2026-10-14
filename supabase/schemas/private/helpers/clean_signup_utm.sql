-- clean_signup_utm: one utm_ tag, ready to store on public.users.
--
-- Trimmed, lowercased, and cut to 100 characters, so " LinkedIn " and
-- "linkedin" count as one source. Blank becomes null. The 100 matches the
-- check constraints on the signup_utm_ columns.

create function private.clean_signup_utm(arg_value text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select left(nullif(lower(trim(arg_value)), ''), 100);
$$;

comment on function private.clean_signup_utm(text) is
  'Trims, lowercases, and cuts a utm_ tag to 100 characters; blank becomes null.';
