SET local check_function_bodies = off;

DROP POLICY "services_insert_member" ON "public"."services";

DROP FUNCTION "public"."publish_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text);

CREATE OR REPLACE FUNCTION private.services_guard_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
begin
  if new.created_by_user_id is distinct from old.created_by_user_id then
    raise exception 'created_by_user_id_is_immutable'
      using errcode = '23514',
            detail = 'The publisher of a service is set on insert and never changes.';
  end if;

  return new;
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
  arg_status             text    DEFAULT 'published'::text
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
    let_categories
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
    input_schema, output_schema, endpoint_url, price_credits, version, status,
    content_hash, published_at
  )
  values (
    arg_owner_id, arg_created_by_user_id, arg_slug, trim(arg_name),
    let_description, arg_service_type,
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
  select let_service_id, unnest(let_categories)
  on conflict do nothing;

  return query select let_service_id, let_created, false;
end;
$function$;

CREATE TRIGGER services_guard_update_trigger
  BEFORE UPDATE ON public.services
  FOR EACH ROW
  EXECUTE FUNCTION private.services_guard_update();

COMMENT ON FUNCTION "public"."publish_service"(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text) IS 'Idempotent upsert of a service and its categories, keyed on (owner_id, slug). No-ops when the content hash matches.';

GRANT EXECUTE ON FUNCTION "private"."services_guard_update"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."publish_service"(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text) TO PUBLIC, "postgres", "service_role";

ALTER TABLE "public"."services"
  ADD COLUMN "created_by_user_id" uuid NOT NULL DEFAULT auth.uid();

ALTER TABLE "public"."services"
  ADD CONSTRAINT "services_created_by_user_id_fkey" FOREIGN KEY (created_by_user_id) REFERENCES public.users(id);

CREATE INDEX services_created_by_user_idx ON public.services USING btree (created_by_user_id);

CREATE POLICY "services_insert_member" ON "public"."services"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((public.is_member(owner_id) AND (created_by_user_id = ( SELECT auth.uid() AS uid))));
