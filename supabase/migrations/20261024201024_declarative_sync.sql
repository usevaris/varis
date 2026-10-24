SET local check_function_bodies = off;

DROP FUNCTION "private"."fee_credits"(integer);

DROP FUNCTION "public"."publish_service"(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text);

DROP FUNCTION "public"."update_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text);

CREATE OR REPLACE FUNCTION private.fee_credits (
  arg_price_credits integer
)
  RETURNS integer
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select (arg_price_credits::bigint * 5 / 100)::integer;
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

CREATE OR REPLACE FUNCTION public.record_payout (
  arg_owner_id         text,
  arg_period           date,
  arg_cutoff           timestamp with time zone,
  arg_minimum_credits  bigint,
  arg_fee_flat_credits bigint,
  arg_fee_percent      integer
)
  RETURNS TABLE (
    payout_id      text,
    payout_credits bigint,
    payout_status  text,
    transfer_id    text,
    payout_key     text,
    created        boolean
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_key text;
  let_existing public.transactions;
  let_config private.owner_configs;
  let_credits bigint;
  let_fee bigint;
  let_transfer bigint;
  let_payout_id text;
begin
  if arg_period is null or arg_period <> date_trunc('month', arg_period)::date then
    raise exception 'payout_period_must_start_a_month' using errcode = '22023';
  end if;

  if arg_cutoff is null or arg_cutoff > now() then
    raise exception 'payout_cutoff_must_be_past' using errcode = '22023';
  end if;

  if arg_minimum_credits is null or arg_minimum_credits <= 0 then
    raise exception 'payout_minimum_must_be_positive' using errcode = '22023';
  end if;

  if arg_fee_flat_credits is null or arg_fee_flat_credits < 0 then
    raise exception 'payout_fee_flat_must_not_be_negative' using errcode = '22023';
  end if;

  if arg_fee_percent is null or arg_fee_percent not between 0 and 100 then
    raise exception 'payout_fee_percent_out_of_range' using errcode = '22023';
  end if;

  let_key := format('payout:%s:%s', arg_owner_id, to_char(arg_period, 'YYYY-MM'));

  -- Serialises with reversals of this owner's earnings and with a second run
  -- racing this one. The second waits here, then finds the first's row.
  perform 1 from public.owners as o where o.id = arg_owner_id for update;
  if not found then
    raise exception 'owner_not_found' using errcode = 'P0002';
  end if;

  select * into let_existing
  from public.transactions as t
  where t.idempotency_key = let_key;

  if let_existing.id is not null then
    return query select
      let_existing.id,
      (-let_existing.credits - coalesce(let_existing.fee_credits, 0))::bigint,
      let_existing.status,
      let_existing.external_reference,
      let_key,
      false;
    return;
  end if;

  select * into let_config
  from private.owner_configs as c
  where c.owner_id = arg_owner_id;

  if let_config.stripe_account_id is null or let_config.payouts_status <> 'verified' then
    raise exception 'payout_account_not_verified'
      using errcode = '23514',
            detail = format('Owner %s has payouts status %s.',
              arg_owner_id, coalesce(let_config.payouts_status, 'not_started'));
  end if;

  select tc.credits into let_credits
  from private.transferable_credits(arg_cutoff, arg_owner_id) as tc;

  let_credits := coalesce(let_credits, 0);

  if let_credits < arg_minimum_credits then
    return;
  end if;

  -- transactions.credits is an integer: $214,748.36 in one row.
  if let_credits > 2147483647 then
    raise exception 'payout_too_large_for_one_row'
      using errcode = '22003',
            detail = format('%s credits for owner %s.', let_credits, arg_owner_id);
  end if;

  -- Multiply before dividing: arg_fee_percent / 100 is 0 in integer
  -- arithmetic. The division rounds a fractional credit down.
  let_fee := arg_fee_flat_credits + let_credits * arg_fee_percent / 100;

  -- A fee that swallows the payout means the minimum and the fee disagree in
  -- payout-rules.ts. Nothing here can pay a provider less than nothing.
  if let_fee >= let_credits then
    raise exception 'payout_fee_exceeds_payout'
      using errcode = '23514',
            detail = format('A %s credit fee on %s credits for owner %s.',
              let_fee, let_credits, arg_owner_id);
  end if;

  -- Stripe moves whole cents. $25.01 is 250,100 credits and a 32,501 credit
  -- fee, which leaves 217,599: Stripe gets 217,500 and 99 stay in earnings.
  let_transfer := (let_credits - let_fee) / 100 * 100;

  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, held_at, payout_period, idempotency_key
  )
  values (
    arg_owner_id, 'payout', -(let_transfer + let_fee)::integer,
    (let_transfer + let_fee)::integer, let_fee::integer,
    'hold', now(), arg_period, let_key
  )
  returning id into let_payout_id;

  return query select
    let_payout_id, let_transfer, 'hold'::text, null::text, let_key, true;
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

COMMENT ON FUNCTION "private"."fee_credits"(integer) IS 'The buyer fee on a price in credits: 5%, rounded down to the whole credit.';

COMMENT ON FUNCTION "public"."publish_service"(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text) IS 'Idempotent upsert of a service and its categories, keyed on (owner_id, slug). No-ops when the content hash matches.';

COMMENT ON FUNCTION "public"."update_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text) IS 'Partial update of one service by id, for its own owner. Null arguments mean "not supplied". No-ops when the merged content hash matches.';

GRANT EXECUTE ON FUNCTION "private"."fee_credits"(integer) TO "postgres";

REVOKE ALL ON FUNCTION "public"."publish_service"(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."publish_service"(text, uuid, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."update_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."update_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text, text, text) TO "postgres", "service_role";
