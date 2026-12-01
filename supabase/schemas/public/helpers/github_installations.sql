-- Connecting a GitHub account to an owner, and keeping up with what happens
-- to the installation on GitHub afterwards. See tables/017_github_installations.sql.
--
-- Security definer, service_role only. The callers derive arg_owner_id and
-- arg_user_id from the session (resolveActor), never from the request.

-- connect_github_installation: records that arg_owner_id now publishes from
-- this installation.
--
-- The caller has already proved, with the user's GitHub access token, that
-- the user can reach the installation, and passes the account as GitHub
-- reported it. This checks membership and ownership:
--
--   connected          a new row.
--   already_connected  the owner had it; the account's login and type are
--                      refreshed, since both can change on GitHub.
--
-- Raises not_a_member (42501) when the user isn't a member of the owner, and
-- installation_taken (23505) when another owner connected it first. Moving an
-- installation between owners waits for a real case.
create or replace function public.connect_github_installation(
  arg_installation_id bigint,
  arg_owner_id text,
  arg_user_id uuid,
  arg_account_id bigint,
  arg_account_login text,
  arg_account_type text
)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  let_existing_owner_id text;
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  insert into public.github_installations (
    id, owner_id, connected_by_user_id, account_id, account_login, account_type
  )
  values (
    arg_installation_id, arg_owner_id, arg_user_id,
    arg_account_id, arg_account_login, arg_account_type
  )
  on conflict (id) do nothing;

  if found then
    return 'connected';
  end if;

  select gi.owner_id into let_existing_owner_id
  from public.github_installations as gi
  where gi.id = arg_installation_id
  for update;

  if let_existing_owner_id <> arg_owner_id then
    raise exception 'installation_taken'
      using errcode = '23505',
            detail = 'Another workspace already connected this GitHub installation.';
  end if;

  update public.github_installations
  set account_login = arg_account_login,
      account_type = arg_account_type,
      updated_at = now()
  where id = arg_installation_id;

  return 'already_connected';
end;
$$;

comment on function public.connect_github_installation(bigint, text, uuid, bigint, text, text) is
  'Connects a verified GitHub installation to an owner the user belongs to. Returns connected or already_connected.';

-- record_github_installation_event: what the installation webhook reports.
--
--   deleted    the app was uninstalled: removed_at, kept once set.
--   suspend    an admin suspended it: suspended_at, kept once set.
--   unsuspend  clears suspended_at.
--
-- Returns false for an installation no owner connected, which is normal: the
-- webhook can arrive before, or without, the setup callback.
create or replace function public.record_github_installation_event(
  arg_installation_id bigint,
  arg_action text
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
begin
  if arg_action not in ('deleted', 'suspend', 'unsuspend') then
    raise exception 'invalid_installation_action' using errcode = '22023';
  end if;

  update public.github_installations
  set removed_at = case
        when arg_action = 'deleted' then coalesce(removed_at, now())
        else removed_at
      end,
      suspended_at = case
        when arg_action = 'suspend' then coalesce(suspended_at, now())
        when arg_action = 'unsuspend' then null
        else suspended_at
      end,
      updated_at = now()
  where id = arg_installation_id;

  return found;
end;
$$;

comment on function public.record_github_installation_event(bigint, text) is
  'Records an uninstall, suspension, or unsuspension from the installation webhook. False when no owner connected it.';
