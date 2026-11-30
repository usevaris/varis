-- slugify: any text in the owner slug alphabet, for
-- public.suggest_owner_slug.
--
-- Lowercase; every run of characters outside a to z and 0 to 9 becomes one
-- hyphen; no hyphen at either end; 39 characters at most. Null when nothing
-- is left.
create or replace function private.slugify(arg_text text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select nullif(
    rtrim(
      left(
        btrim(regexp_replace(lower(coalesce(arg_text, '')), '[^a-z0-9]+', '-', 'g'), '-'),
        39
      ),
      '-'
    ),
    ''
  );
$$;

comment on function private.slugify(text) is
  'Lowercase a-z, 0-9, and single hyphens, trimmed, at most 39 characters. Null when empty.';
