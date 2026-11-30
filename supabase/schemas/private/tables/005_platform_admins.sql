-- platform_admins: users who may see platform-wide figures on /a/admin.
--
-- One question, one table: may this user read sign-ups, invocations, proof
-- points, and the platform position across every owner? It is not owner
-- roles. members.role answers what a user may do within one owner, and stays
-- out of scope; a row here grants nothing inside any owner.
--
-- In private, which the API does not expose. Only the security definer
-- functions in public/helpers/platform_admin.sql read it, and nothing writes
-- it: rows are added by hand in the SQL editor, never seeded, because user IDs
-- differ between local and production.
--
--   insert into private.platform_admins (user_id)
--   select id from public.users where email = '<sign-in email>';
--
-- Row-level security is on with no policy, so no role but the functions'
-- owner can read it. That advisor warning stays on purpose.
create table private.platform_admins (
  user_id uuid primary key references public.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table private.platform_admins enable row level security;

comment on table private.platform_admins is
  'Users who may read platform-wide figures. Added by hand; read only by the admin functions.';
