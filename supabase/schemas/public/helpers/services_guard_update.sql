-- Keeps services.created_by_user_id write-once.
--
-- The update policy lets any member edit their owner's services, and row-level
-- security cannot compare old and new values, so without this a member could
-- reattribute a service to someone else. publish_service's upsert never sets
-- the column on conflict, so it passes through untouched.
create or replace function private.services_guard_update ()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.created_by_user_id is distinct from old.created_by_user_id then
    raise exception 'created_by_user_id_is_immutable'
      using errcode = '23514',
            detail = 'The publisher of a service is set on insert and never changes.';
  end if;

  return new;
end;
$$;

create trigger services_guard_update_trigger
  before update on public.services
  for each row
  execute function private.services_guard_update();
