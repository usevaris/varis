SET local check_function_bodies = off;

DROP VIEW "public"."balances";

DROP FUNCTION "public"."admin_overview"(uuid);

DROP FUNCTION "public"."grant_signup_credits"(text, uuid, integer);

ALTER TABLE "public"."transactions"
  ADD COLUMN "grant_reason" text;

CREATE OR REPLACE FUNCTION private.first_action_grant_credits()
  RETURNS integer
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select 20000;
$function$;

CREATE OR REPLACE FUNCTION private.grant_first_action_credits (
  arg_owner_id text,
  arg_reason   text
)
  RETURNS text
  LANGUAGE plpgsql
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_transaction_id text;
begin
  if arg_reason is null
    or arg_reason not in ('first_publish', 'first_top_up', 'first_invocation') then
    raise exception 'invalid_grant_reason' using errcode = '22023';
  end if;

  perform 1 from public.owners where id = arg_owner_id for update;
  if not found then
    raise exception 'owner_not_found' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.transactions
    where owner_id = arg_owner_id and transaction_type = 'grant'
  ) then
    return null;
  end if;

  insert into public.transactions (
    owner_id, transaction_type, credits, status, completed_at, grant_reason
  )
  values (
    arg_owner_id, 'grant', private.first_action_grant_credits(), 'settled',
    now(), arg_reason
  )
  returning id into let_transaction_id;

  return let_transaction_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.transactions_guard_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
begin
  if new.id is distinct from old.id
    or new.owner_id is distinct from old.owner_id
    or new.transaction_type is distinct from old.transaction_type
    or new.credits is distinct from old.credits
    or new.gross_credits is distinct from old.gross_credits
    or new.fee_credits is distinct from old.fee_credits
    or new.invocation_id is distinct from old.invocation_id
    or new.parent_transaction_id is distinct from old.parent_transaction_id
    or new.payout_period is distinct from old.payout_period
    or new.idempotency_key is distinct from old.idempotency_key
    or new.grant_reason is distinct from old.grant_reason
    or new.created_at is distinct from old.created_at
  then
    raise exception 'transaction_amounts_are_immutable'
      using errcode = '23514',
            detail = 'Only status and its timestamps may change. Correct a transaction with a reversal row.';
  end if;

  -- Forward only. hold -> settled, hold -> failed. Nothing else, ever.
  -- A settled row does not become failed, and neither terminal state moves
  -- again: undoing a settlement is a reversal row, not an edit.
  if old.status <> new.status then
    if not (old.status = 'hold' and new.status in ('settled', 'failed')) then
      raise exception 'invalid_status_transition'
        using errcode = '23514',
              detail = format('%s -> %s is not allowed', old.status, new.status);
    end if;
  end if;

  -- The two outcome fields of a payout, written once as it leaves hold: the
  -- transfer as it settles, the reason as it fails. A payout is held before
  -- Stripe is called, so neither can exist on insert. Every other row, and
  -- every other moment, keeps both exactly as they were.
  if new.external_reference is distinct from old.external_reference
    and not (
      old.transaction_type = 'payout'
      and old.status = 'hold' and new.status = 'settled'
      and old.external_reference is null
    )
  then
    raise exception 'transaction_amounts_are_immutable'
      using errcode = '23514',
            detail = 'external_reference is set once, when a payout settles.';
  end if;

  if new.failure_reason is distinct from old.failure_reason
    and not (
      old.transaction_type = 'payout'
      and old.status = 'hold' and new.status = 'failed'
      and old.failure_reason is null
    )
  then
    raise exception 'transaction_amounts_are_immutable'
      using errcode = '23514',
            detail = 'failure_reason is set once, when a payout fails.';
  end if;

  -- Write-once timestamps. A second settle would otherwise silently move the
  -- clock and break any reconstruction of a past balance.
  if old.held_at is not null and new.held_at is distinct from old.held_at then
    raise exception 'held_at_is_write_once' using errcode = '23514';
  end if;

  if old.completed_at is not null and new.completed_at is distinct from old.completed_at then
    raise exception 'completed_at_is_write_once' using errcode = '23514';
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_overview (
  arg_user_id uuid
)
  RETURNS TABLE (
    users_total                bigint,
    signups_7d                 bigint,
    agents_active              bigint,
    services_published         bigint,
    invocations_30d            bigint,
    invocations_success_30d    bigint,
    invocations_failed_30d     bigint,
    outside_spend_credits      bigint,
    outside_spenders           bigint,
    outside_paid_spend_credits bigint,
    independent_services       bigint,
    self_serve_publishes       bigint,
    topups_total               bigint,
    topups_total_credits       bigint,
    topups_by_others           bigint,
    topups_by_others_credits   bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_admin_owner_ids text[];
  let_outside_spend bigint;
  let_outside_spenders bigint;
  let_outside_paid_spend bigint;
begin
  perform private.require_platform_admin(arg_user_id);

  select coalesce(array_agg(a.owner_id), '{}')
  into let_admin_owner_ids
  from private.platform_admin_owner_ids() as a (owner_id);

  with outside as (
    select sp.owner_id, sum(sp.spend_credits) as spend_credits
    from private.settled_unreversed_spend() as sp
    where not (sp.owner_id = any (let_admin_owner_ids))
      and not exists (
        select 1
        from public.services as s
        where s.owner_id = sp.owner_id
          and s.published_at is not null
      )
    group by sp.owner_id
  )
  select
    coalesce(sum(o.spend_credits), 0)::bigint,
    count(*),
    coalesce(sum(greatest(0, o.spend_credits - coalesce(g.credits, 0))), 0)::bigint
  into let_outside_spend, let_outside_spenders, let_outside_paid_spend
  from outside as o
  left join lateral (
    select sum(t.credits) as credits
    from public.transactions as t
    where t.owner_id = o.owner_id
      and t.transaction_type = 'grant'
  ) as g on true;

  return query
  select
    (select count(*) from public.users as u),
    (select count(*) from public.users as u
      where u.created_at >= now() - interval '7 days'),
    (select count(*) from public.agents as ag where ag.revoked_at is null),
    (select count(*) from public.services as s where s.status = 'published'),
    (select count(*) from public.invocations as i
      where i.created_at >= now() - interval '30 days'),
    (select count(*) from public.invocations as i
      where i.created_at >= now() - interval '30 days'
        and i.status = 'success'),
    (select count(*) from public.invocations as i
      where i.created_at >= now() - interval '30 days'
        and i.status = 'failed'),
    let_outside_spend,
    let_outside_spenders,
    let_outside_paid_spend,
    (select count(*) from public.services as s
      where s.status = 'published'
        and not (s.owner_id = any (let_admin_owner_ids))
        and exists (
          select 1
          from public.invocations as i
          where i.service_id = s.id
            and i.status = 'success'
            and i.agent_owner_id <> i.provider_owner_id
        )),
    (select count(*) from public.services as s
      where s.published_at is not null
        and not exists (
          select 1
          from private.platform_admins as a
          where a.user_id = s.created_by_user_id
        )),
    (select count(*) from public.transactions as t
      where t.transaction_type = 'topup'
        and t.status = 'settled'),
    (select coalesce(sum(t.credits), 0)::bigint from public.transactions as t
      where t.transaction_type = 'topup'
        and t.status = 'settled'),
    (select count(*) from public.transactions as t
      where t.transaction_type = 'topup'
        and t.status = 'settled'
        and not (t.owner_id = any (let_admin_owner_ids))),
    (select coalesce(sum(t.credits), 0)::bigint from public.transactions as t
      where t.transaction_type = 'topup'
        and t.status = 'settled'
        and not (t.owner_id = any (let_admin_owner_ids)));
end;
$function$;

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
    perform private.grant_first_action_credits(arg_owner_id, 'first_top_up');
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

CREATE OR REPLACE FUNCTION public.grant_first_invocation_credits (
  arg_owner_id       text,
  arg_charge_credits integer
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_available bigint;
begin
  if arg_charge_credits is null or arg_charge_credits <= 0 then
    raise exception 'charge_must_be_positive' using errcode = '22023';
  end if;

  -- The same lock grant_first_action_credits takes, held for the balance read
  -- too, so a concurrent call can't change what the grant has to cover.
  perform 1 from public.owners where id = arg_owner_id for update;
  if not found then
    raise exception 'owner_not_found' using errcode = 'P0002';
  end if;

  select b.available_credits into let_available
  from public.balances as b
  where b.owner_id = arg_owner_id;

  if coalesce(let_available, 0) + private.first_action_grant_credits()
    < arg_charge_credits then
    return 0;
  end if;

  if private.grant_first_action_credits(arg_owner_id, 'first_invocation') is null then
    return 0;
  end if;

  return private.first_action_grant_credits();
end;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'auth'
  AS $function$
declare
  let_owner_id text;
  let_first_name text;
  let_last_name text;
begin
  select n.first_name, n.last_name
  into let_first_name, let_last_name
  from private.user_names(new.raw_user_meta_data) n;

  insert into public.owners (name)
  values ('Untitled Workspace')
  returning id into let_owner_id;

  insert into public.users (
    id,
    email,
    first_name,
    last_name,
    signup_utm_source,
    signup_utm_medium,
    signup_utm_campaign
  )
  values (
    new.id,
    new.email,
    let_first_name,
    let_last_name,
    private.clean_signup_utm(new.raw_user_meta_data ->> 'utm_source'),
    private.clean_signup_utm(new.raw_user_meta_data ->> 'utm_medium'),
    private.clean_signup_utm(new.raw_user_meta_data ->> 'utm_campaign')
  );

  insert into public.members (user_id, owner_id, role)
  values (new.id, let_owner_id, 'admin');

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

  if arg_status = 'published' then
    perform private.grant_first_action_credits(arg_owner_id, 'first_publish');
  end if;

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

  if coalesce(arg_status, let_existing.status) = 'published' then
    perform private.grant_first_action_credits(arg_owner_id, 'first_publish');
  end if;

  return query select arg_service_id, false;
end;
$function$;

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_grant_reason_shape" CHECK (
CASE
    WHEN (transaction_type = 'grant'::text) THEN ((grant_reason IS NULL) OR (grant_reason = ANY (ARRAY['first_publish'::text, 'first_top_up'::text, 'first_invocation'::text])))
    ELSE (grant_reason IS NULL)
END);

CREATE VIEW "public"."balances" WITH (security_invoker=true) AS  SELECT o.id AS owner_id,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = ANY (ARRAY['hold'::text, 'settled'::text])) AND (t.pool = 'credits'::text))), (0)::bigint) AS available_credits,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = 'settled'::text) AND (t.pool = 'credits'::text))), (0)::bigint) AS settled_credits,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = ANY (ARRAY['hold'::text, 'settled'::text])) AND (t.pool = 'earnings'::text))), (0)::bigint) AS available_earnings,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = 'settled'::text) AND (t.pool = 'earnings'::text))), (0)::bigint) AS settled_earnings,
    COALESCE(sum(t.fee_credits) FILTER (WHERE ((t.status = 'settled'::text) AND (t.transaction_type = 'earning'::text))), (0)::bigint) AS lifetime_fee_credits
   FROM (public.owners o
     LEFT JOIN ( SELECT tx.id,
            tx.owner_id,
            tx.transaction_type,
            tx.credits,
            tx.gross_credits,
            tx.fee_credits,
            tx.status,
            tx.invocation_id,
            tx.parent_transaction_id,
            tx.reversal_reason,
            tx.reversed_by,
            tx.external_reference,
            tx.payout_period,
            tx.idempotency_key,
            tx.failure_reason,
            tx.grant_reason,
            tx.created_at,
            tx.held_at,
            tx.completed_at,
                CASE
                    WHEN (tx.transaction_type = ANY (ARRAY['topup'::text, 'grant'::text, 'invocation'::text, 'transfer_in'::text])) THEN 'credits'::text
                    WHEN (tx.transaction_type = ANY (ARRAY['earning'::text, 'payout'::text, 'transfer_out'::text])) THEN 'earnings'::text
                    WHEN (tx.transaction_type = 'reversal'::text) THEN
                    CASE
                        WHEN (parent.transaction_type = ANY (ARRAY['topup'::text, 'grant'::text, 'invocation'::text, 'transfer_in'::text])) THEN 'credits'::text
                        ELSE 'earnings'::text
                    END
                    ELSE NULL::text
                END AS pool
           FROM (public.transactions tx
             LEFT JOIN public.transactions parent ON ((parent.id = tx.parent_transaction_id)))) t ON ((t.owner_id = o.id)))
  GROUP BY o.id;

CREATE UNIQUE INDEX transactions_one_grant_per_owner_idx ON public.transactions USING btree (owner_id)
  WHERE (transaction_type = 'grant'::text);

COMMENT ON FUNCTION "private"."grant_first_action_credits"(text, text) IS 'The $2 first-action grant, once per owner. Returns null when the owner already had a grant.';

COMMENT ON FUNCTION "public"."grant_first_invocation_credits"(text, integer) IS 'Grants the first-action credits on a first paid call the balance cannot cover, when the grant covers it. Returns the credits granted, or 0.';

COMMENT ON FUNCTION "public"."handle_new_user"() IS 'Signup provisioning. Creates user, owner, and admin membership atomically. Grants no credits.';

COMMENT ON VIEW "public"."balances" IS 'Derived balances per owner. Available counts open holds; settled does not. Never cached, never stored.';

GRANT EXECUTE ON FUNCTION "private"."first_action_grant_credits"() TO "postgres";

GRANT EXECUTE ON FUNCTION "private"."grant_first_action_credits"(text, text) TO "postgres";

REVOKE ALL ON FUNCTION "public"."admin_overview"(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_overview"(uuid) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."grant_first_invocation_credits"(text, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."grant_first_invocation_credits"(text, integer) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."balances" TO "anon", "authenticated", "postgres", "service_role";
