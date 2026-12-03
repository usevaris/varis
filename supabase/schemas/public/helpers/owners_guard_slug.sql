-- Guards owners.slug: reserved slugs stay with Varis, and a slug locks once
-- the owner has published something.
--
-- RESERVED. A slug in private.is_reserved_owner_slug, such as usevaris,
-- skills, or admin, is refused unless the owner has a platform admin member.
-- That exception is how Varis's own workspace publishes as usevaris. An owner
-- already holding a slug that a later list adds keeps it, because only a
-- change to the slug is checked.
--
-- LOCKED. A slug is the first half of every `owner/name` an agent installs
-- and every install command a creator shares, so once anything is out there
-- under it, changing it would break those names. Slug changes and redirects
-- after that point are a later sprint. Setting a slug for the first time,
-- from null, is always allowed: an owner that published services before
-- skills existed has no slug yet, and picks one when it first publishes a
-- skill.
--
-- "Published" means a service that left draft (published now, or published
-- and later disabled; published_at can't say it, because publish_service
-- stamps it on drafts too), or any skill: a skill row exists only once it
-- published, and stays when deprecated, since installs still name it.
--
-- Security definer so it can read the platform admin list in private, which
-- members can't. It reads only rows about the owner being updated, and the
-- update policy has already checked the caller is a member of it.
create or replace function private.owners_guard_slug ()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
begin
  if new.slug is not distinct from old.slug then
    return new;
  end if;

  if new.slug is not null
    and private.is_reserved_owner_slug(new.slug)
    and new.id not in (select private.platform_admin_owner_ids())
  then
    raise exception 'owner_slug_reserved'
      using errcode = '23514',
            detail = format('%s is reserved by Varis.', new.slug);
  end if;

  if old.slug is not null and (
    exists (
      select 1
      from public.services as s
      where s.owner_id = new.id
        and s.status <> 'draft'
    )
    or exists (select 1 from public.skills as k where k.owner_id = new.id)
  ) then
    raise exception 'owner_slug_locked'
      using errcode = '23514',
            detail = 'The slug locks once the owner publishes a skill or a service.';
  end if;

  return new;
end;
$$;

-- Update only: handle_new_user inserts every owner with no slug, and nothing
-- else inserts owners.
create trigger owners_guard_slug_trigger
  before update of slug on public.owners
  for each row
  execute function private.owners_guard_slug();
