SET local check_function_bodies = off;

DROP FUNCTION "private"."service_content_hash"(text, text, text, jsonb, jsonb, text, integer, text, text, text[]);

DROP FUNCTION "public"."publish_service"(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text);

DROP FUNCTION "public"."update_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text);

ALTER TABLE "public"."services"
  ADD COLUMN "method" text NOT NULL DEFAULT 'GET'::text;

CREATE OR REPLACE FUNCTION private.service_content_hash (
  arg_name           text,
  arg_description    text,
  arg_service_type   text,
  arg_input_schema   jsonb,
  arg_output_schema  jsonb,
  arg_endpoint_url   text,
  arg_price_credits  integer,
  arg_version        text,
  arg_status         text,
  arg_category_slugs text[],
  arg_method         text
)
  RETURNS text
  LANGUAGE plpgsql
  IMMUTABLE
  SET search_path TO 'public', 'extensions', 'pg_temp'
  AS $function$
declare
  let_sorted_slugs text[];
begin
  -- Sort so ['media','finance'] and ['finance','media'] hash the same.
  -- Without this, reordering a list reads as a change.
  select array_agg(s order by s) into let_sorted_slugs
  from unnest(coalesce(arg_category_slugs, array[]::text[])) as s;

  -- jsonb normalizes key order, so two schemas written in a different order
  -- hash identically. Array order INSIDE a schema is not normalized: a
  -- `required` list reordered by hand still reads as a change. That is a known
  -- false positive and it is cheaper than canonicalizing JSON Schema.
  return encode(
    digest(
      concat_ws(
        E'\n',
        trim(arg_name),
        coalesce(arg_description, ''),
        arg_service_type,
        arg_input_schema::text,
        arg_output_schema::text,
        arg_endpoint_url,
        arg_price_credits::text,
        arg_version,
        arg_status,
        array_to_string(coalesce(let_sorted_slugs, array[]::text[]), ','),
        arg_method
      ),
      'sha256'
    ),
    'hex'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.publish_service (
  arg_owner_id           text,
  arg_created_by_user_id uuid,
  arg_slug               text,
  arg_name               text,
  arg_description        text,
  arg_service_type       text,
  arg_category_slugs     text[],
  arg_input_schema       jsonb,
  arg_output_schema      jsonb,
  arg_endpoint_url       text,
  arg_price_cents        integer,
  arg_version            text    DEFAULT '1.0.0'::text,
  arg_status             text    DEFAULT 'published'::text,
  arg_method             text    DEFAULT 'GET'::text
)
  RETURNS TABLE (
    service_id text,
    created    boolean,
    unchanged  boolean
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'extensions', 'private', 'pg_temp'
  AS $function$
declare
  let_service_id text;
  let_created boolean;
  let_content_hash text;
  let_existing_hash text;
  let_description text;
  let_categories text[];
 let_price_credits integer := arg_price_cents * 100;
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
    let_price_credits,
    arg_version,
    arg_status,
    let_categories,
    arg_method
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
    owner_id, created_by_user_id, slug, name, description, service_type,
    input_schema, output_schema, endpoint_url, method, price_credits, version,
    status, content_hash, published_at
  )
  values (
    arg_owner_id, arg_created_by_user_id, arg_slug, trim(arg_name),
    let_description, arg_service_type,
    arg_input_schema, arg_output_schema, arg_endpoint_url, arg_method,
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

  return query select let_service_id, let_created, false;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_service (
  arg_owner_id       text,
  arg_service_id     text,
  arg_name           text    DEFAULT NULL::text,
  arg_description    text    DEFAULT NULL::text,
  arg_service_type   text    DEFAULT NULL::text,
  arg_category_slugs text[]  DEFAULT NULL::text[],
  arg_input_schema   jsonb   DEFAULT NULL::jsonb,
  arg_output_schema  jsonb   DEFAULT NULL::jsonb,
  arg_endpoint_url   text    DEFAULT NULL::text,
  arg_price_cents    integer DEFAULT NULL::integer,
  arg_version        text    DEFAULT NULL::text,
  arg_status         text    DEFAULT NULL::text,
  arg_method         text    DEFAULT NULL::text
)
  RETURNS TABLE (
    service_id text,
    unchanged  boolean
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'extensions', 'private', 'pg_temp'
  AS $function$
declare
  let_existing public.services;
  let_categories text[];
  let_price_credits integer;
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

  let_price_credits := case
    when arg_price_cents is null then let_existing.price_credits
    else arg_price_cents * 100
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
    coalesce(arg_method, let_existing.method)
  );

  if let_existing.content_hash = let_content_hash then
    return query select arg_service_id, true;
    return;
  end if;

  update public.services as s
  set
    name = trim(coalesce(arg_name, s.name)),
    description = coalesce(arg_description, s.description),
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

  return query select arg_service_id, false;
end;
$function$;

ALTER TABLE "public"."services"
  ADD CONSTRAINT "services_endpoint_no_query" CHECK (((POSITION(('?'::text) IN (endpoint_url)) = 0) AND (POSITION(('#'::text) IN (endpoint_url)) = 0)));

ALTER TABLE "public"."services"
  ADD CONSTRAINT "services_method_valid" CHECK ((method = ANY (ARRAY['GET'::text, 'POST'::text])));

COMMENT ON FUNCTION "private"."service_content_hash"(text, text, text, jsonb, jsonb, text, integer, text, text, text[], text) IS 'Digest of the fields that define a service. Shared by publish_service and update_service so the two can never disagree.';

COMMENT ON FUNCTION "public"."publish_service"(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text) IS 'Idempotent upsert of a service and its categories, keyed on (owner_id, slug). No-ops when the content hash matches.';

COMMENT ON FUNCTION "public"."update_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text) IS 'Partial update of one service by id, for its own owner. Null arguments mean "not supplied". No-ops when the merged content hash matches.';

GRANT EXECUTE ON FUNCTION "private"."service_content_hash"(text, text, text, jsonb, jsonb, text, integer, text, text, text[], text) TO "postgres";

REVOKE ALL ON FUNCTION "public"."publish_service"(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."publish_service"(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."update_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."update_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text) TO "postgres", "service_role";
