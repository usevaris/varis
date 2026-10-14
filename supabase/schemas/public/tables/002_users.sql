-- users: the human login.
--
-- Mirrors auth.users so the rest of the schema can reference a table in the
-- public schema. Supabase Auth owns authentication. This row exists so the
-- application can join against it.
--
-- The id stays a uuid. It references auth.users(id), which Supabase owns, so
-- the type is not yours to change. This is the only table in the system without
-- a var_ prefixed ID.
--
-- The only place user_id appears outside members is created_by_user_id, on
-- agents and services, which is attribution only and never authorization.
--
-- This row also anchors the signup grant. The grant dedupes per user, not per
-- owner, because a user can create owners. That dedup key lands in weekend 5
-- with the ledger. What matters now is that this row survives independently of
-- any owner.
--
-- The signup_utm_ columns are the first marketing touch that brought the user:
-- the utm_ tags on the link they landed on before signing up, written once at
-- signup and never again. The values come from metadata the user controls, so
-- they are attribution for counting sign-ups, never for anything that matters.
create table users (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  first_name text,
  last_name text,
  photo text,
  signup_utm_source text check (char_length(signup_utm_source) <= 100),
  signup_utm_medium text check (char_length(signup_utm_medium) <= 100),
  signup_utm_campaign text check (char_length(signup_utm_campaign) <= 100),
  created_at timestamptz not null default now()
);

comment on table users is 'A human login. Authorization runs through members, never through this table directly.';