-- Upserts by (owner_id, slug), which is what makes `varis publish` idempotent.
-- Running it twice against an unchanged varis.json changes nothing.
--
-- Takes owner_id and the acting user explicitly, because the API path runs as
-- service_role with no session, so auth.uid() is null here. The caller derives
-- both from the credential, never from the request body. Granted to
-- service_role only, and it checks membership itself because it runs with
-- elevated rights.
--
-- arg_created_by_user_id is written on insert only. A republish by another
-- member leaves the original publisher in place; a future versions table
-- records who published each version.
--
-- arg_instructions is optional, and declarative like everything else: null
-- or blank stores null, removing any instructions already there. It is last
-- so existing callers keep working.
--
-- arg_method defaults to GET, matching the column. Publishing is declarative,
-- so omitting it on a republish sets GET even if the service was POST. The
-- flat-input rule for GET is checked by the caller before this runs.
--
-- arg_price_credits is the price in credits, like every amount the database
-- stores. The API converts what a developer types, whole US cents today, so
-- a finer price later is an API change, not a database one.
--
-- Unlike agents, an empty category list is an error rather than "all". For an
-- agent, no categories means no restriction. For a service, no categories means
-- it is undiscoverable.
--
-- Every column reference below is qualified. RETURNS TABLE turns service_id,
-- created, and unchanged into plpgsql variables, so an unqualified column of
-- the same name raises an ambiguity error at runtime rather than at creation.
--
-- Publishing is a key action: the first time an owner publishes, it earns
-- the first-action grant, so it can test its own service with real credits.
-- A publish that writes nothing, or saves a draft, earns nothing.
--
-- Returns three flags rather than two. `unchanged` is true when the submitted
-- content hashes to what is already stored, and in that case nothing is
-- written. The CLI prints created, updated, or unchanged from these.
create function public.publish_service(
  arg_owner_id text,
  arg_created_by_user_id uuid,
  arg_slug text,
  arg_name text,
  arg_description text,
  arg_service_type text,
  arg_category_slugs text[],
  arg_input_schema jsonb,
  arg_output_schema jsonb,
  arg_endpoint_url text,
  arg_price_credits integer,
  arg_version text default '1.0.0',
  arg_status text default 'published',
  arg_method text default 'GET',
  arg_instructions text default null
)
returns table (service_id text, created boolean, unchanged boolean)
language plpgsql
volatile
security definer
set search_path = public, extensions, private, pg_temp
as $$
declare
  let_service_id text;
  let_created boolean;
  let_content_hash text;
  let_existing_hash text;
  let_description text;
  let_instructions text;
  let_categories text[];
begin
  -- Elevated rights, so authorization happens here rather than in the caller.
  if not public.is_member(arg_owner_id, arg_created_by_user_id) then
    raise exception 'user % is not a member of owner %',
      arg_created_by_user_id, arg_owner_id
      using errcode = '42501';
  end if;

  if arg_input_schema->>'type' is null or arg_output_schema->>'type' is null then
    raise exception 'input_schema and output_schema must declare a type'
      using errcode = '22023';
  end if;

  if arg_category_slugs is null or cardinality(arg_category_slugs) = 0 then
    raise exception 'a service needs at least one category'
      using errcode = '22023';
  end if;

  let_description := coalesce(arg_description, '');
  -- Blank means none. The column never holds a blank string.
  let_instructions := nullif(trim(arg_instructions), '');

  -- Sort the slugs so ['media','finance'] and ['finance','media'] hash the
  -- same. Without this, reordering a list in varis.json reads as a change.
   select array_agg(distinct s) into let_categories
  from unnest(arg_category_slugs) as s;


  -- Shared with update_service. Two functions hashing the same service
  -- differently would make an update look like a change to one and a no-op to
  -- the other, which is a very hard bug to see.
  let_content_hash := private.service_content_hash(
    arg_name,
    let_description,
    arg_service_type,
    arg_input_schema,
    arg_output_schema,
    arg_endpoint_url,
    arg_price_credits,
    arg_version,
    arg_status,
    let_categories,
    arg_method,
    let_instructions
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
    owner_id, created_by_user_id, slug, name, description, instructions,
    service_type, input_schema, output_schema, endpoint_url, method,
    price_credits, version, status, content_hash, published_at
  )
  values (
    arg_owner_id, arg_created_by_user_id, arg_slug, trim(arg_name),
    let_description, let_instructions, arg_service_type,
    arg_input_schema, arg_output_schema, arg_endpoint_url, arg_method,
    arg_price_credits, arg_version, arg_status,
    let_content_hash, now()
  )
  on conflict (owner_id, slug) do update set
    name = excluded.name,
    description = excluded.description,
    instructions = excluded.instructions,
    service_type = excluded.service_type,
    input_schema = excluded.input_schema,
    output_schema = excluded.output_schema,
    endpoint_url = excluded.endpoint_url,
    method = excluded.method,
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
  select let_service_id, unnest(let_categories)
  on conflict do nothing;

  if arg_status = 'published' then
    perform private.grant_first_action_credits(arg_owner_id, 'first_publish');
  end if;

  return query select let_service_id, let_created, false;
end;
$$;

comment on function public.publish_service is
  'Idempotent upsert of a service and its categories, keyed on (owner_id, slug). No-ops when the content hash matches.';