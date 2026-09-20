-- Upserts by (owner_id, slug), which is what makes `varis publish` idempotent.
-- Running it twice against an unchanged varis.json changes nothing.
--
-- Takes owner_id directly rather than a user id, because the developer key path
-- has no user session. The caller resolves the key to an owner and passes that
-- exact value. Granted to service_role only.
--
-- Unlike agents, an empty category list is an error rather than "all". For an
-- agent, no categories means no restriction. For a service, no categories means
-- it is undiscoverable.
--
-- Every column reference below is qualified. RETURNS TABLE turns service_id,
-- created, and unchanged into plpgsql variables, so an unqualified column of
-- the same name raises an ambiguity error at runtime rather than at creation.
--
-- Returns three flags rather than two. `unchanged` is true when the submitted
-- content hashes to what is already stored, and in that case nothing is
-- written. The CLI prints created, updated, or unchanged from these.
create function public.publish_service(
  arg_owner_id text,
  arg_slug text,
  arg_name text,
  arg_description text,
  arg_service_type text,
  arg_category_slugs text[],
  arg_input_schema jsonb,
  arg_output_schema jsonb,
  arg_endpoint_url text,
  arg_price_cents integer,
  arg_version text default '1.0.0',
  arg_status text default 'published'
)
returns table (service_id text, created boolean, unchanged boolean)
language plpgsql
volatile
security definer
set search_path = public, extensions, private
as $$
declare
  let_service_id text;
  let_created boolean;
  let_content_hash text;
  let_existing_hash text;
  let_description text;
  let_sorted_slugs text[];
 let_price_credits integer := arg_price_cents * 100;
begin
  if arg_input_schema->>'type' is null or arg_output_schema->>'type' is null then
    raise exception 'input_schema and output_schema must declare a type'
      using errcode = '22023';
  end if;

  if arg_category_slugs is null or cardinality(arg_category_slugs) = 0 then
    raise exception 'a service needs at least one category'
      using errcode = '22023';
  end if;

  let_description := coalesce(arg_description, '');

  -- Sort the slugs so ['media','finance'] and ['finance','media'] hash the
  -- same. Without this, reordering a list in varis.json reads as a change.
  select array_agg(s order by s) into let_sorted_slugs
  from unnest(arg_category_slugs) as s;

  -- jsonb normalizes key order, so two schemas written in a different order
  -- hash identically. Array order inside a schema is not normalized: a
  -- `required` list reordered by hand still reads as a change. That is a known
  -- false positive and it is cheaper than canonicalizing JSON Schema.
  let_content_hash := encode(
    digest(
      concat_ws(
        E'\n',
        trim(arg_name),
        let_description,
        arg_service_type,
        arg_input_schema::text,
        arg_output_schema::text,
        arg_endpoint_url,
        arg_price_cents::text,
        arg_version,
        arg_status,
        array_to_string(let_sorted_slugs, ',')
      ),
      'sha256'
    ),
    'hex'
  );

  select id, content_hash into let_service_id, let_existing_hash
  from public.services
  where owner_id = arg_owner_id and slug = arg_slug;

  -- Nothing changed, so write nothing. updated_at stays where it was, which
  -- keeps it meaningful.
  if let_service_id is not null and let_existing_hash = let_content_hash then
    return query select let_service_id, false, true;
    return;
  end if;

  insert into public.services (
    owner_id, slug, name, description, service_type,
    input_schema, output_schema, endpoint_url, price_credits, version, status,
    content_hash, published_at
  )
  values (
    arg_owner_id, arg_slug, trim(arg_name), let_description, arg_service_type,
    arg_input_schema, arg_output_schema, arg_endpoint_url,
    let_price_credits, arg_version, arg_status,
    let_content_hash, now()
  )
  on conflict (owner_id, slug) do update set
    name = excluded.name,
    description = excluded.description,
    service_type = excluded.service_type,
    input_schema = excluded.input_schema,
    output_schema = excluded.output_schema,
    endpoint_url = excluded.endpoint_url,
    price_credits = excluded.price_credits,
    version = excluded.version,
    status = excluded.status,
    content_hash = excluded.content_hash,
    published_at = now(),
    updated_at = now()
  -- xmax = 0 distinguishes an insert from an update in an upsert.
  returning id, (xmax = 0) into let_service_id, let_created;

  -- Replace the assignments wholesale so republishing with a shorter list
  -- actually removes categories.
  --
  -- Aliased because RETURNS TABLE makes service_id an implicit plpgsql
  -- variable, which collides with the column of the same name. The let_ and
  -- arg_ prefixes do not cover output names, so qualify every column reference
  -- in a function that returns a table.
  delete from public.service_category_assignments as assignments
  where assignments.service_id = let_service_id;

  -- The foreign key rejects any slug that is not a real category.
  insert into public.service_category_assignments (service_id, category_slug)
  select let_service_id, unnest(let_sorted_slugs)
  on conflict do nothing;

  return query select let_service_id, let_created, false;
end;
$$;

comment on function public.publish_service is
  'Idempotent upsert of a service and its categories, keyed on (owner_id, slug). No-ops when the content hash matches.';