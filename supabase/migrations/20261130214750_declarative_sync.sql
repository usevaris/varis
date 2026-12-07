SET local check_function_bodies = off;

DROP FUNCTION "private"."fee_credits"(integer);

CREATE OR REPLACE FUNCTION private.buyer_fee_credits (
  arg_price_credits integer
)
  RETURNS integer
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select (arg_price_credits::bigint * 25 / 1000)::integer;
$function$;

CREATE OR REPLACE FUNCTION private.provider_fee_credits (
  arg_price_credits integer
)
  RETURNS integer
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select (arg_price_credits::bigint * 10 / 100)::integer;
$function$;

CREATE OR REPLACE FUNCTION public.check_invocation_allowed (
  arg_agent_id   text,
  arg_service_id text
)
  RETURNS TABLE (
    allowed           boolean,
    reason            text,
    price_credits     integer,
    shortfall_credits integer
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_owner_id text;
  let_price integer;
  let_available bigint;
  let_violation text;
begin
  select a.owner_id into let_owner_id
  from public.agents as a
  where a.id = arg_agent_id;

  if let_owner_id is null then
    raise exception 'agent_not_found' using errcode = 'P0002';
  end if;

  select s.price_credits into let_price
  from public.services as s
  where s.id = arg_service_id;

  if let_price is null then
    raise exception 'service_not_found' using errcode = 'P0002';
  end if;

  -- Free service. Nothing to check, nothing to fund.
  if let_price = 0 then
    return query select true, null::text, 0, 0;
    return;
  end if;

  -- What the hold will charge: the price plus the buyer fee. price_credits
  -- comes back as this figure, because it is what the caller must fund.
  let_price := let_price + private.buyer_fee_credits(let_price);

  let_violation := private.agent_spend_limit_violation(arg_agent_id, let_price);
  if let_violation is not null then
    return query select false, let_violation, let_price, 0;
    return;
  end if;

  select b.available_credits into let_available
  from public.balances as b
  where b.owner_id = let_owner_id;

  if coalesce(let_available, 0) < let_price then
    return query select
      false,
      'insufficient_funds',
      let_price,
      (let_price - coalesce(let_available, 0))::integer;
    return;
  end if;

  return query select true, null::text, let_price, 0;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hold_invocation_credits (
  arg_invocation_id text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_invocation public.invocations;
  let_available bigint;
  let_fee integer;
  let_credits integer;
  let_violation text;
  let_transaction_id text;
begin
  select * into let_invocation
  from public.invocations
  where id = arg_invocation_id;

  if let_invocation.id is null then
    raise exception 'invocation_not_found' using errcode = 'P0002';
  end if;

  -- Free service. No commitment, no row.
  if let_invocation.price_credits = 0 then
    return null;
  end if;

  -- What the buyer pays. Limits and the balance are checked against this,
  -- never the bare price: a limit set to exactly the price cannot cover the
  -- fee.
  let_fee := private.buyer_fee_credits(let_invocation.price_credits);
  let_credits := let_invocation.price_credits + let_fee;

  -- THE LOCK. Serializes every credit-spending call for this owner.
  --
  -- Without it two concurrent invocations each read a balance that covers
  -- them, neither sees the other's hold, both pass, and the owner goes
  -- negative. Held until the surrounding transaction commits.
  --
  -- `for no key update`, not `for update`: the invocation's insert already
  -- holds the foreign key's share lock on this row, in this transaction and
  -- in every concurrent one. `for update` conflicts with that share lock, so
  -- two calls each waited for the other's and deadlocked. `for no key
  -- update` doesn't, yet still excludes another hold and the `for update`
  -- that grants, top-ups, and payouts take. begin_invocation takes this lock
  -- before its insert, so here it's normally held already.
  perform 1 from public.owners
  where id = let_invocation.agent_owner_id
  for no key update;

  let_violation := private.agent_spend_limit_violation(
    let_invocation.agent_id, let_credits
  );
  if let_violation is not null then
    raise exception using
      errcode = '22023',
      message = let_violation,
      detail = 'Re-checked under lock after the pre-check passed.';
  end if;

  select available_credits into let_available
  from public.balances
  where owner_id = let_invocation.agent_owner_id;

  if coalesce(let_available, 0) < let_credits then
    raise exception 'insufficient_funds'
      using errcode = '22023',
            detail = (let_credits - coalesce(let_available, 0))::text;
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, invocation_id, held_at
  )
  values (
    let_invocation.agent_owner_id, 'invocation', -let_credits, let_credits, let_fee,
    'hold', arg_invocation_id, now()
  )
  returning id into let_transaction_id;

  return let_transaction_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.search_services (
  arg_query             text    DEFAULT NULL::text,
  arg_category_slugs    text[]  DEFAULT NULL::text[],
  arg_max_price_credits integer DEFAULT NULL::integer,
  arg_limit             integer DEFAULT 20,
  arg_cursor_rank       real    DEFAULT NULL::real,
  arg_cursor_id         text    DEFAULT NULL::text,
  arg_service_id        text    DEFAULT NULL::text
)
  RETURNS TABLE (
    id            text,
    slug          text,
    name          text,
    description   text,
    instructions  text,
    service_type  text,
    price_credits integer,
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
  SET search_path TO 'public', 'private', 'pg_temp'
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
$function$;

CREATE OR REPLACE FUNCTION public.settle_invocation (
  arg_invocation_id text
)
  RETURNS TABLE (
    invocation_transaction_id text,
    earning_transaction_id    text
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_hold public.transactions;
  let_provider_owner_id text;
  let_price integer;
  let_provider_fee integer;
  let_earning_id text;
begin
  select * into let_hold
  from public.transactions
  where invocation_id = arg_invocation_id
    and transaction_type = 'invocation';

  -- Free invocation, or one that never reached the ledger.
  if let_hold.id is null then
    return;
  end if;

  if let_hold.status <> 'hold' then
    raise exception 'invocation_not_held'
      using errcode = '23514',
            detail = format('The charge is already %s.', let_hold.status);
  end if;

  select i.provider_owner_id into let_provider_owner_id
  from public.invocations as i
  where i.id = arg_invocation_id;

  update public.transactions
  set status = 'settled', completed_at = now()
  where id = let_hold.id;

  -- The price comes off the HOLD, not from services.price_credits. Re-reading
  -- it would let a price change mid-flight make the consumer's charge and the
  -- provider's earning disagree.
  --
  -- The buyer paid price + buyer fee; the buyer fee stays on the invocation
  -- row, where the buyer paid it. The provider earns the price less the
  -- provider fee (private.provider_fee_credits), recorded on the earning:
  -- gross is the price, fee is Varis's share, credits is what they keep.
  let_price := let_hold.gross_credits - let_hold.fee_credits;
  let_provider_fee := private.provider_fee_credits(let_price);

  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits,
    status, invocation_id, completed_at
  )
  values (
    let_provider_owner_id, 'earning', let_price - let_provider_fee, let_price,
    let_provider_fee, 'settled', arg_invocation_id, now()
  )
  returning id into let_earning_id;

  return query select let_hold.id, let_earning_id;
end;
$function$;

COMMENT ON FUNCTION "private"."buyer_fee_credits"(integer) IS 'The buyer fee on a price in credits: 2.5%, rounded down to the whole credit.';

COMMENT ON FUNCTION "private"."provider_fee_credits"(integer) IS 'The provider fee on a price in credits: 10%, rounded down to the whole credit.';

COMMENT ON FUNCTION "public"."settle_invocation"(text) IS 'Settles the hold and writes the provider earning, the price less the provider fee, in one statement.';

GRANT EXECUTE ON FUNCTION "private"."buyer_fee_credits"(integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "private"."provider_fee_credits"(integer) TO "postgres";
