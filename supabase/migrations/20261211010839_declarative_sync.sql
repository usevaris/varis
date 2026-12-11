SET local check_function_bodies = off;

DROP FUNCTION "private"."first_action_grant_credits"();

DROP FUNCTION "private"."grant_first_action_credits"(text, text);

DROP FUNCTION "public"."grant_first_invocation_credits"(text, integer);

CREATE OR REPLACE FUNCTION public.credit_topup (
  arg_owner_id           text,
  arg_credits            integer,
  arg_external_reference text
)
  RETURNS TABLE (
    transaction_id text,
    credited       boolean
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_transaction_id text;
  let_existing public.transactions;
begin
  if arg_credits is null or arg_credits <= 0 then
    raise exception 'topup_must_be_positive' using errcode = '22023';
  end if;

  if arg_external_reference is null or trim(arg_external_reference) = '' then
    raise exception 'topup_reference_required' using errcode = '22023';
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, status, completed_at, external_reference
  )
  values (
    arg_owner_id, 'topup', arg_credits, 'settled', now(), arg_external_reference
  )
  on conflict (external_reference) where external_reference is not null
    do nothing
  returning id into let_transaction_id;

  if let_transaction_id is not null then
    return query select let_transaction_id, true;
    return;
  end if;

  select * into let_existing
  from public.transactions
  where external_reference = arg_external_reference;

  if let_existing.owner_id is distinct from arg_owner_id
    or let_existing.credits is distinct from arg_credits
    or let_existing.transaction_type is distinct from 'topup' then
    raise exception 'topup_reference_conflict'
      using errcode = '23505',
            detail = format(
              '%s is already recorded as %s for %s credits on %s',
              arg_external_reference, let_existing.transaction_type,
              let_existing.credits, let_existing.owner_id
            );
  end if;

  return query select let_existing.id, false;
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
  arg_price_credits      integer,
  arg_version            text    DEFAULT '1.0.0'::text,
  arg_status             text    DEFAULT 'published'::text,
  arg_method             text    DEFAULT 'GET'::text,
  arg_instructions       text    DEFAULT NULL::text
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
  arg_price_credits  integer DEFAULT NULL::integer,
  arg_version        text    DEFAULT NULL::text,
  arg_status         text    DEFAULT NULL::text,
  arg_method         text    DEFAULT NULL::text,
  arg_instructions   text    DEFAULT NULL::text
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

  return query select arg_service_id, false;
end;
$function$;
