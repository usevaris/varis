-- supabase/schemas/helpers/update_service.sql
--
-- Partial update of one service, by id, for its own owner.
--
-- Every argument except the owner and the id defaults to null, and null means
-- "not supplied" rather than "set to null". That reading is safe here because
-- no updatable column is nullable: description defaults to '', everything else
-- is not null. If a nullable column is ever added, this convention stops
-- working for it and that column needs a separate presence flag.
--
-- instructions is that nullable column, and it uses the blank string as its
-- flag: null means "not supplied", and '' means "remove them". The API maps
-- a JSON null to ''.
--
-- Separate from publish_service because the two key on different things.
-- publish_service upserts by slug, which is what a CLI running against a
-- codebase needs. This one targets an id, which is what a dashboard edit and a
-- PATCH need, and it can change status without touching anything else.
--
-- arg_price_credits is the price in credits, converted by the API, as for
-- publish_service.
--
-- A PATCH can publish a draft, so an update that leaves the service published
-- earns the first-action grant on the same terms as publish_service.
--
-- Returns `unchanged` on the same terms as publish_service: when the merged
-- definition hashes to what is already stored, nothing is written and
-- updated_at does not move.
create or replace function public.update_service (
  arg_owner_id text,
  arg_service_id text,
  arg_name text default null,
  arg_description text default null,
  arg_service_type text default null,
  arg_category_slugs text[] default null,
  arg_input_schema jsonb default null,
  arg_output_schema jsonb default null,
  arg_endpoint_url text default null,
  arg_price_credits integer default null,
  arg_version text default null,
  arg_status text default null,
  arg_method text default null,
  arg_instructions text default null
)
returns table (service_id text, unchanged boolean)
language plpgsql
volatile
security definer
set search_path = public, extensions, private, pg_temp
as $$
declare
  let_existing public.services;
  let_categories text[];
  let_price_credits integer;
  let_instructions text;
  let_content_hash text;
begin
  -- Ownership is checked in two steps on purpose. A service that does not
  -- exist and a service owned by someone else are different answers, and the
  -- caller gets 404 for one and 403 for the other. Published services are
  -- public, so there is nothing to hide by collapsing them.
  select * into let_existing
  from public.services
  where id = arg_service_id;

  if let_existing.id is null then
    raise exception 'service_not_found' using errcode = 'P0002';
  end if;

  if let_existing.owner_id <> arg_owner_id then
    raise exception 'service_not_owned' using errcode = '42501';
  end if;

  if arg_input_schema is not null and arg_input_schema->>'type' is null then
    raise exception 'input_schema must declare a type' using errcode = '22023';
  end if;

  if arg_output_schema is not null and arg_output_schema->>'type' is null then
    raise exception 'output_schema must declare a type' using errcode = '22023';
  end if;

  -- An explicitly empty list is an error, the same as on publish: a service
  -- with no categories is undiscoverable. Omitting the argument leaves the
  -- existing assignments alone.
  if arg_category_slugs is not null and cardinality(arg_category_slugs) = 0 then
    raise exception 'a service needs at least one category' using errcode = '22023';
  end if;

  if arg_category_slugs is null then
    select coalesce(array_agg(a.category_slug order by a.category_slug), array[]::text[])
    into let_categories
    from public.service_category_assignments as a
    where a.service_id = arg_service_id;
  else
    let_categories := arg_category_slugs;
  end if;

  let_price_credits := coalesce(arg_price_credits, let_existing.price_credits);

  let_instructions := case
    when arg_instructions is null then let_existing.instructions
    else nullif(trim(arg_instructions), '')
  end;

  -- Hash the MERGED definition, not the supplied fields. A PATCH that sets a
  -- field back to its current value has to come out unchanged.
  let_content_hash := private.service_content_hash(
    coalesce(arg_name, let_existing.name),
    coalesce(arg_description, let_existing.description),
    coalesce(arg_service_type, let_existing.service_type),
    coalesce(arg_input_schema, let_existing.input_schema),
    coalesce(arg_output_schema, let_existing.output_schema),
    coalesce(arg_endpoint_url, let_existing.endpoint_url),
    let_price_credits,
    coalesce(arg_version, let_existing.version),
    coalesce(arg_status, let_existing.status),
    let_categories,
    coalesce(arg_method, let_existing.method),
    let_instructions
  );

  if let_existing.content_hash = let_content_hash then
    return query select arg_service_id, true;
    return;
  end if;

  update public.services as s
  set
    name = trim(coalesce(arg_name, s.name)),
    description = coalesce(arg_description, s.description),
    instructions = let_instructions,
    service_type = coalesce(arg_service_type, s.service_type),
    input_schema = coalesce(arg_input_schema, s.input_schema),
    output_schema = coalesce(arg_output_schema, s.output_schema),
    endpoint_url = coalesce(arg_endpoint_url, s.endpoint_url),
    method = coalesce(arg_method, s.method),
    price_credits = let_price_credits,
    version = coalesce(arg_version, s.version),
    status = coalesce(arg_status, s.status),
    content_hash = let_content_hash,
    published_at = now(),
    updated_at = now()
  where s.id = arg_service_id;

  -- Only touch assignments when the caller supplied a list. Replacing them
  -- wholesale is what makes a shorter list actually remove a category.
  if arg_category_slugs is not null then
    delete from public.service_category_assignments as assignments
    where assignments.service_id = arg_service_id;

    -- The foreign key rejects any slug that is not a real category.
    insert into public.service_category_assignments (service_id, category_slug)
    select arg_service_id, unnest(let_categories)
    on conflict do nothing;
  end if;

  if coalesce(arg_status, let_existing.status) = 'published' then
    perform private.grant_first_action_credits(arg_owner_id, 'first_publish');
  end if;

  return query select arg_service_id, false;
end;
$$;

revoke all on function public.update_service (text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function public.update_service (text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text) to service_role;

comment on function public.update_service is
  'Partial update of one service by id, for its own owner. Null arguments mean "not supplied". No-ops when the merged content hash matches.';