-- github_installations: the GitHub accounts an owner has connected to Varis
-- through the publishing app.
--
-- A creator installs the publishing app on a GitHub account (theirs or an
-- organisation's) and picks repositories. GitHub calls that an installation
-- and gives it a numeric ID, which is this table's key. Every push webhook
-- names its installation, and the installation names the owner the push
-- publishes to. An owner can connect several accounts; an installation
-- belongs to one owner.
--
-- A row is written only by connect_github_installation, after the callback
-- route has proved, with a GitHub user access token, that the person in the
-- browser can reach the installation. The installation_id GitHub puts on the
-- setup URL can be forged, so it's never trusted alone.
--
-- Rows are never deleted: deliveries reference them. Uninstalling the app on
-- GitHub sets removed_at; a reinstall gets a new installation ID and a new row.
create table public.github_installations (
  -- GitHub's installation ID.
  id bigint primary key
    constraint github_installations_id_positive check (id > 0),

  owner_id text not null references public.owners (id) on delete cascade,

  -- The member who connected it. Hears about rejected pushes until roles
  -- exist (Q7).
  connected_by_user_id uuid not null references public.users (id),

  -- The GitHub account the app is installed on, as GitHub reported it at
  -- connection. The login can change on GitHub; the ID can't.
  account_id bigint not null
    constraint github_installations_account_id_positive check (account_id > 0),
  account_login text not null
    constraint github_installations_account_login_length
      check (char_length(account_login) between 1 and 39),
  account_type text not null
    constraint github_installations_account_type check (account_type in ('User', 'Organization')),

  -- Set from the installation webhook. While either is set, pushes are
  -- ignored.
  suspended_at timestamptz,
  removed_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index github_installations_owner_id_idx
  on public.github_installations (owner_id);

create index github_installations_connected_by_user_id_idx
  on public.github_installations (connected_by_user_id);

comment on table public.github_installations is
  'GitHub accounts connected through the publishing app, each to one owner.';
