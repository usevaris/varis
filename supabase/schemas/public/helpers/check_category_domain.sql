-- check_category_domain: a service or a skill takes only categories meant for
-- it.
--
-- Each category says which products may use it in categories.domains. The
-- foreign key on an assignment table already rejects a slug that isn't a
-- category at all; this rejects one that is, but belongs to the other
-- product, such as a service tagged 'refactoring' or a skill tagged
-- 'weather'.
--
-- One function for every assignment table, told its domain by the trigger
-- argument: 'service' on service_category_assignments, and 'skill' on
-- skill_category_assignments.
--
-- Raises 23503, the foreign key violation code, on purpose: to a service, a
-- skill-only category is as unknown as a misspelt one, and the publish and
-- update routes already turn 23503 into "contains an unknown category".
--
-- Not security definer: categories is readable by everyone, and the caller
-- already passed the assignment table's own row-level security.
create or replace function private.check_category_domain ()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  let_domain text := tg_argv[0];
begin
  if not exists (
    select 1
    from public.categories as c
    where c.slug = new.category_slug
      and let_domain = any (c.domains)
  ) then
    raise exception 'category_outside_domain'
      using errcode = '23503',
            detail = format('%s is not a %s category.', new.category_slug, let_domain);
  end if;

  return new;
end;
$$;

create trigger service_category_assignments_domain_trigger
  before insert or update of category_slug on public.service_category_assignments
  for each row
  execute function private.check_category_domain('service');

create trigger skill_category_assignments_domain_trigger
  before insert or update of category_slug on public.skill_category_assignments
  for each row
  execute function private.check_category_domain('skill');
