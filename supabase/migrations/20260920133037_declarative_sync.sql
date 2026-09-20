SET local check_function_bodies = off;

ALTER TABLE "public"."services"
  ADD COLUMN "search_vector" tsvector GENERATED ALWAYS AS
    ((setweight(to_tsvector('english'::regconfig, COALESCE(name, ''::text)), 'A'::"char") || setweight(to_tsvector('english'::regconfig, COALESCE(description, ''::text)),
    'B'::"char"))) STORED;

CREATE OR REPLACE FUNCTION public.search_services (
  arg_query             text    DEFAULT NULL::text,
  arg_category_slugs    text[]  DEFAULT NULL::text[],
  arg_max_price_credits integer DEFAULT NULL::integer,
  arg_limit             integer DEFAULT 20,
  arg_cursor_rank       real    DEFAULT NULL::real,
  arg_cursor_id         text    DEFAULT NULL::text
)
  RETURNS TABLE (
    id            text,
    slug          text,
    name          text,
    description   text,
    service_type  text,
    price_credits integer,
    price_cents   integer,
    version       text,
    status        text,
    provider_name text,
    categories    text[],
    input_schema  jsonb,
    output_schema jsonb,
    created_at    timestamp with time zone,
    updated_at    timestamp with time zone,
    rank          real
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_query tsquery;
  let_limit integer;
begin
  -- Cap the page size here as well as in the route. The route is one caller;
  -- the function is the boundary.
  let_limit := least(greatest(coalesce(arg_limit, 20), 1), 100);

  -- websearch_to_tsquery parses what people actually type: bare words, "quoted
  -- phrases", OR, and -excluded. Unlike to_tsquery it never raises on
  -- malformed input, so a caller cannot 500 the endpoint with a stray
  -- parenthesis.
  --
  -- The tradeoff: no prefix matching. websearch_to_tsquery has no syntax for
  -- 'weath:*', so a truncated term matches nothing. If agents send partial
  -- words often enough to matter, this is where you would switch to
  -- to_tsquery with the input sanitised and ':*' appended.
  if arg_query is not null and length(trim(arg_query)) > 0 then
    let_query := websearch_to_tsquery('english', arg_query);
  end if;

  return query
  select
    s.id,
    s.slug,
    s.name,
    s.description,
    s.service_type,
    s.price_credits,
    (s.price_credits / 100),
    s.version,
    s.status,
    o.name as provider_name,
    coalesce(
      array(
        select a.category_slug
        from public.service_category_assignments as a
        where a.service_id = s.id
        order by a.category_slug
      ),
      array[]::text[]
    ) as categories,
    s.input_schema,
    s.output_schema,
    s.created_at,
    s.updated_at,
    -- A constant rank when nobody searched, so the ordering below stays
    -- well-defined and the cursor keeps working on an unfiltered browse.
    case
      when let_query is null then 0::real
      else ts_rank(s.search_vector, let_query)
    end as rank
  from public.services as s
  join public.owners as o on o.id = s.owner_id
  where s.status = 'published'
    and (let_query is null or s.search_vector @@ let_query)
    and (
      arg_max_price_credits is null
      or s.price_credits <= arg_max_price_credits
    )
    -- Matches a service carrying ANY of the requested categories. && is array
    -- overlap. Requiring all of them would be @>, and would return almost
    -- nothing in practice.
    and (
      arg_category_slugs is null
      or cardinality(arg_category_slugs) = 0
      or exists (
        select 1
        from public.service_category_assignments as a
        where a.service_id = s.id
          and a.category_slug = any (arg_category_slugs)
      )
    )
    -- The keyset comparison. Read it as: strictly worse rank, or the same rank
    -- and a later id. id breaks ties so the ordering is total, which is what
    -- makes paging stable.
    and (
      arg_cursor_rank is null
      or arg_cursor_id is null
      or (
        case
          when let_query is null then 0::real
          else ts_rank(s.search_vector, let_query)
        end,
        s.id
      ) < (arg_cursor_rank, arg_cursor_id)
    )
  -- Must mirror the comparison above exactly, including direction, or paging
  -- silently skips rows.
  order by rank desc, s.id desc
  limit let_limit;
end;
$function$;

CREATE INDEX services_search_vector_idx ON public.services USING gin (search_vector);

COMMENT ON COLUMN "public"."services"."search_vector" IS 'Generated from name (weight A) and description (weight B). Never written directly.';

COMMENT ON FUNCTION "public"."search_services"(text, text[], integer, integer, real, text) IS 'Ranked, keyset-paginated discovery over published services. Never returns endpoint_url.';

REVOKE ALL ON FUNCTION "public"."search_services"(text, text[], integer, integer, real, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."search_services"(text, text[], integer, integer, real, text) TO "postgres", "service_role";

ALTER TABLE "public"."services"
  ALTER COLUMN "id" SET DEFAULT private.generate_id('srvc'::text);
