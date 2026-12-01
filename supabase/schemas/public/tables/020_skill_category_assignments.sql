-- skill_category_assignments: the categories a skill's listing.json names.
--
-- Replaced as a whole each time the listing changes. Only categories whose
-- domains include 'skill' are allowed: private.check_category_domain checks
-- on insert, as it does for services.
create table public.skill_category_assignments (
  skill_id text not null references public.skills (id) on delete cascade,
  category_slug text not null references public.categories (slug),
  primary key (skill_id, category_slug)
);

create index skill_category_assignments_slug_idx
  on public.skill_category_assignments (category_slug);

comment on table public.skill_category_assignments is
  'Many-to-many between skills and categories, from listing.json.';
