-- service_category_assignments: a service belongs to one or more categories.
--
-- A junction table rather than a text[] column on services, because the foreign
-- key rejects a slug that is not a real category. An array column accepts
-- 'finanace' silently and the service then never appears in discovery.
--
-- Agent scope resolves on any match: an agent may invoke a service if any of
-- the service's categories appears in the agent's allowlist. All-match would
-- let a provider's tagging decision silently narrow other people's agents.
create table public.service_category_assignments (
  service_id text not null
    references public.services(id) on delete cascade,
  category_slug text not null
    references public.service_categories(slug),
  primary key (service_id, category_slug)
);

create index service_category_assignments_slug_idx
  on public.service_category_assignments (category_slug);

comment on table public.service_category_assignments is
  'Many-to-many between services and categories. Discovery and agent scope both read this.';