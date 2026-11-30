-- supabase/schemas/helpers/search_services.sql
--
-- Discovery. Published services only, ranked, keyset paginated.
--
-- In SQL rather than a PostgREST query because ranking and the two-column
-- cursor comparison are both awkward to express through the client, and
-- because the ranking rules are worth having in one readable place.
--
-- instructions are returned because agents choose and call services from
-- this result: they may name another service to call first.
--
-- price_credits is what one call charges, the buyer fee included: the figure
-- hold_invocation_credits takes, so the price an agent reads is the price it
-- pays, to the credit. The provider's own price never leaves this function.
--
-- endpoint_url is deliberately absent from the return type. Discovery tells a
-- caller what a service does and what it costs, never where it lives. Routing
-- is the gateway's job.
create or replace function public.search_services (
  arg_query text default null,
  arg_category_slugs text[] default null,
  arg_max_price_credits integer default null,
  arg_limit integer default 20,
  -- The cursor, split into its two halves. Keyset rather than offset: offset
  -- shifts when someone publishes mid-page, so a caller paging through can see
  -- a row twice or miss one entirely.
  arg_cursor_rank real default null,
  arg_cursor_id text default null,
  -- One service by id, for GET /v1/services/{id} read by anyone but its
  -- owner: the same shape and the same charge as discovery, from one place.
  arg_service_id text default null
)
returns table (
  id text,
  slug text,
  name text,
  description text,
  instructions text,
  service_type text,
  price_credits integer,
  version text,
  status text,
  provider_name text,
  categories text[],
  input_schema jsonb,
  output_schema jsonb,
  created_at timestamptz,
  updated_at timestamptz,
  rank real
)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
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
    s.instructions,
    s.service_type,
    s.price_credits + private.buyer_fee_credits(s.price_credits),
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
    and (arg_service_id is null or s.id = arg_service_id)
    and (let_query is null or s.search_vector @@ let_query)
    and (
      arg_max_price_credits is null
      or s.price_credits + private.buyer_fee_credits(s.price_credits) <= arg_max_price_credits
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
$$;

revoke all on function public.search_services (text, text[], integer, integer, real, text, text) from public, anon, authenticated;
grant execute on function public.search_services (text, text[], integer, integer, real, text, text) to service_role;

comment on function public.search_services is
  'Ranked, keyset-paginated discovery over published services. Never returns endpoint_url.';