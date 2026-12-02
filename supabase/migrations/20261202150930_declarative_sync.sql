SET local check_function_bodies = off;

DROP VIEW "public"."balances";

ALTER TABLE "public"."transactions"
  DROP CONSTRAINT "transactions_credits_sign";

ALTER TABLE "public"."transactions"
  DROP CONSTRAINT "transactions_fees_shape";

ALTER TABLE "public"."transactions"
  DROP CONSTRAINT "transactions_references_shape";

ALTER TABLE "public"."transactions"
  DROP CONSTRAINT "transactions_type_valid";

CREATE TABLE "public"."skill_installs" (
  "skill_id"           text                     NOT NULL,
  "agent_id"           text                     NOT NULL,
  "created_by_user_id" uuid,
  "closed_at"          timestamp with time zone,
  "created_at"         timestamp with time zone NOT NULL DEFAULT now(),
  "fingerprint"        text                     NOT NULL DEFAULT private.generate_id('fgpt'::text),
  CONSTRAINT "skill_installs_fingerprint_format" CHECK ((fingerprint ~ '^var_fgpt_[0-9A-Za-z]{14}$'::text)),
  CONSTRAINT "skill_installs_pkey" PRIMARY KEY (fingerprint)
);

ALTER TABLE "public"."skill_installs"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."skill_version_installs" (
  "fingerprint"      text                     NOT NULL,
  "skill_version_id" text                     NOT NULL,
  "transaction_id"   text,
  "delivered_at"     timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "skill_version_installs_transaction_unique" UNIQUE (transaction_id),
  "id"               text                     NOT NULL DEFAULT private.generate_id('svin'::text),
  CONSTRAINT "skill_version_installs_id_format" CHECK ((id ~ '^var_svin_[0-9A-Za-z]{14}$'::text)),
  CONSTRAINT "skill_version_installs_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."skill_version_installs"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."owners"
  ADD COLUMN "allow_qualifying_update" text NOT NULL DEFAULT 'always'::text;

ALTER TABLE "public"."transactions"
  ADD COLUMN "acting_agent_id" text;

CREATE OR REPLACE FUNCTION private.add_agent_install (
  arg_agent_id text,
  arg_skill_id text,
  arg_user_id  uuid
)
  RETURNS TABLE (
    fingerprint      text,
    skill_version_id text,
    charged_credits  integer,
    installed        boolean
  )
  LANGUAGE plpgsql
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_agent public.agents;
  let_skill public.skills;
  let_install public.skill_installs;
  let_version public.skill_versions;
  let_charge integer := 0;
  let_problem record;
  let_charge_id text;
begin
  select * into let_agent from public.agents as a where a.id = arg_agent_id;
  if not found then
    raise exception 'agent_not_found' using errcode = 'P0002';
  end if;
  if let_agent.revoked_at is not null then
    raise exception 'agent_revoked' using errcode = '42501';
  end if;

  select * into let_skill from public.skills as s where s.id = arg_skill_id;
  if not found then
    raise exception 'skill_not_found' using errcode = 'P0002';
  end if;

  -- Already installed: hand it back, with the version it has now.
  select * into let_install
  from public.skill_installs as si
  where si.skill_id = arg_skill_id and si.agent_id = arg_agent_id and si.closed_at is null;
  if found then
    return query
    select let_install.fingerprint, iv.skill_version_id, 0, false
    from public.skill_version_installs as iv
    where iv.fingerprint = let_install.fingerprint
    order by iv.delivered_at desc
    limit 1;
    return;
  end if;

  if let_skill.deprecated_at is not null then
    raise exception 'skill_deprecated'
      using errcode = '22023', detail = coalesce(let_skill.successor_skill_id, '');
  end if;

  let_version := private.latest_approved_skill_version(arg_skill_id);
  if let_version.id is null then
    raise exception 'skill_unavailable' using errcode = '22023';
  end if;

  -- The price plus the buyer fee, unless the skill is free.
  if let_skill.price_credits > 0 then
    let_charge := let_skill.price_credits + private.buyer_fee_credits(let_skill.price_credits);
    select * into let_problem
    from private.skill_charge_problem(arg_agent_id, let_agent.owner_id, let_charge);
    if let_problem.out_problem is not null then
      raise exception using
        errcode = '22023',
        message = let_problem.out_problem,
        detail = coalesce(let_problem.out_shortfall_credits::text, '');
    end if;
  end if;

  insert into public.skill_installs (skill_id, agent_id, created_by_user_id)
  values (arg_skill_id, arg_agent_id, arg_user_id)
  returning * into let_install;

  -- The charge first, so the install's first delivery can point to it.
  if let_charge > 0 then
    let_charge_id := private.insert_skill_sale(
      arg_agent_id, let_agent.owner_id, let_skill.owner_id, let_skill.price_credits
    );
  end if;

  insert into public.skill_version_installs (fingerprint, skill_version_id, transaction_id)
  values (let_install.fingerprint, let_version.id, let_charge_id);

  return query select let_install.fingerprint, let_version.id, let_charge, true;
end;
$function$;

CREATE OR REPLACE FUNCTION private.agent_spend_limit_violation (
  arg_agent_id text,
  arg_credits  integer
)
  RETURNS text
  LANGUAGE plpgsql
  STABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_agent public.agents;
  let_spent_today bigint;
begin
  select * into let_agent from public.agents where id = arg_agent_id;

  if let_agent.id is null then
    raise exception 'agent_not_found' using errcode = 'P0002';
  end if;

  if let_agent.per_call_credit_limit is not null
    and arg_credits > let_agent.per_call_credit_limit
  then
    return 'per_call_limit_exceeded';
  end if;

  if let_agent.daily_credit_limit is not null then
    -- Counts holds as well as settled spend. Credits promised to a call still
    -- in flight are not available to promise again, and a daily limit that
    -- only counted completed calls could be blown by concurrency alone.
    --
    -- Failed rows drop out, so a day of provider outages does not consume the
    -- agent's budget.
    --
    -- date_trunc uses the database timezone, which is UTC. An owner in Lagos
    -- sees their day roll over at 1am local. Worth stating in the docs rather
    -- than solving.
    --
    -- Every spending row names its agent (acting_agent_id), so calls and
    -- skill charges (Q13), and whatever comes next, are one sum.
    select coalesce(-sum(t.credits), 0) into let_spent_today
    from public.transactions as t
    where t.acting_agent_id = arg_agent_id
      and t.status in ('hold', 'settled')
      and t.created_at >= date_trunc('day', now());

    if let_spent_today + arg_credits > let_agent.daily_credit_limit then
      return 'daily_limit_exceeded';
    end if;
  end if;

  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION private.insert_skill_sale (
  arg_agent_id        text,
  arg_buyer_owner_id  text,
  arg_seller_owner_id text,
  arg_price_credits   integer
)
  RETURNS text
  LANGUAGE plpgsql
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_buyer_fee integer := private.buyer_fee_credits(arg_price_credits);
  let_provider_fee integer := private.provider_fee_credits(arg_price_credits);
  let_charge_id text;
begin
  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits, status,
    acting_agent_id, completed_at
  )
  values (
    arg_buyer_owner_id, 'skill_charge', -(arg_price_credits + let_buyer_fee),
    arg_price_credits + let_buyer_fee, let_buyer_fee, 'settled', arg_agent_id, now()
  )
  returning id into let_charge_id;

  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits, status,
    parent_transaction_id, completed_at
  )
  values (
    arg_seller_owner_id, 'skill_earning', arg_price_credits - let_provider_fee,
    arg_price_credits, let_provider_fee, 'settled', let_charge_id, now()
  );

  return let_charge_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.latest_approved_skill_version (
  arg_skill_id text
)
  RETURNS public.skill_versions
  LANGUAGE sql
  STABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select v.*
  from public.skill_versions as v
  where v.skill_id = arg_skill_id and v.status = 'approved'
  order by v.number desc
  limit 1;
$function$;

CREATE OR REPLACE FUNCTION private.settled_unreversed_spend()
  RETURNS TABLE (
    owner_id      text,
    invocation_id text,
    spend_credits bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
begin
  return query
  select t.owner_id, t.invocation_id, (-t.credits)::bigint
  from public.transactions as t
  where t.transaction_type in ('invocation', 'skill_charge')
    and t.status = 'settled'
    and not exists (
      select 1
      from public.transactions as r
      where r.transaction_type = 'reversal'
        and r.parent_transaction_id = t.id
    );
end;
$function$;

CREATE OR REPLACE FUNCTION private.skill_charge_problem (
  arg_agent_id       text,
  arg_owner_id       text,
  arg_charge_credits integer,
  OUT                out_problem text,
  OUT                out_shortfall_credits integer
)
  RETURNS record
  LANGUAGE plpgsql
  STABLE
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_available bigint;
begin
  out_problem := private.agent_spend_limit_violation(arg_agent_id, arg_charge_credits);
  if out_problem is not null then
    return;
  end if;

  select b.available_credits into let_available
  from public.balances as b
  where b.owner_id = arg_owner_id;

  if coalesce(let_available, 0) < arg_charge_credits then
    out_problem := 'insufficient_funds';
    out_shortfall_credits := arg_charge_credits - coalesce(let_available, 0);
  end if;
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
    or new.acting_agent_id is distinct from old.acting_agent_id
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

CREATE OR REPLACE FUNCTION private.transferable_credits (
  arg_cutoff   timestamp with time zone,
  arg_owner_id text                     DEFAULT NULL::text
)
  RETURNS TABLE (
    owner_id text,
    credits  bigint
  )
  LANGUAGE sql
  STABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select
    t.owner_id,
    (greatest(0, sum(t.credits)) / 100 * 100)::bigint
  from public.transactions as t
  left join public.transactions as p
    on p.id = t.parent_transaction_id
  where (arg_owner_id is null or t.owner_id = arg_owner_id)
    and (
      (t.transaction_type in ('earning', 'skill_earning')
        and t.status = 'settled'
        and t.completed_at <= arg_cutoff)
      or (t.transaction_type = 'payout'
        and t.status in ('hold', 'settled'))
      or (t.transaction_type = 'transfer_out'
        and t.status = 'settled')
      or (t.transaction_type = 'reversal'
        and (
          (p.transaction_type in ('earning', 'skill_earning') and p.completed_at <= arg_cutoff)
          or p.transaction_type in ('payout', 'transfer_out')
        ))
    )
  group by t.owner_id;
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
      and not exists (
        select 1
        from public.skills as sk
        where sk.owner_id = sp.owner_id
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

CREATE OR REPLACE FUNCTION public.deliver_skill_update (
  arg_agent_id          text,
  arg_fingerprint       text,
  arg_accept_qualifying boolean DEFAULT NULL::boolean
)
  RETURNS TABLE (
    status            text,
    fingerprint       text,
    skill_version_id  text,
    tier              text,
    charged_credits   integer,
    problem           text,
    shortfall_credits integer,
    replaced_skill_id text
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_install public.skill_installs;
  let_other public.skill_installs;
  let_replaced_skill_id text;
  let_owner public.owners;
  let_skill public.skills;
  let_successor text;
  let_hops integer := 0;
  let_current_version_id text;
  let_current_number integer;
  let_latest public.skill_versions;
  let_tier text;
  let_price integer;
  let_charge integer := 0;
  let_problem record;
  let_charge_id text;
begin
  select * into let_install from public.skill_installs as si where si.fingerprint = arg_fingerprint;
  if not found then
    raise exception 'install_not_found' using errcode = 'P0002';
  end if;
  if let_install.agent_id <> arg_agent_id then
    raise exception 'fingerprint_mismatch' using errcode = '42501';
  end if;

  select o.* into let_owner
  from public.owners as o
  join public.agents as a on a.owner_id = o.id
  where a.id = arg_agent_id
  for update of o;

  -- Follow renames to the skill the install belongs to now.
  let_replaced_skill_id := let_install.skill_id;
  loop
    select s.successor_skill_id into let_successor from public.skills as s where s.id = let_install.skill_id;
    exit when let_successor is null;
    let_hops := let_hops + 1;
    if let_hops > 20 then
      raise exception 'successor_chain_too_long' using errcode = '54000';
    end if;

    select * into let_other
    from public.skill_installs as si
    where si.skill_id = let_successor and si.agent_id = arg_agent_id and si.closed_at is null;
    if found then
      update public.skill_installs as si set closed_at = now()
      where si.fingerprint = let_install.fingerprint and si.closed_at is null;
      let_install := let_other;
    else
      update public.skill_installs as si set skill_id = let_successor
      where si.fingerprint = let_install.fingerprint
      returning * into let_install;
    end if;
  end loop;

  if let_install.closed_at is not null then
    raise exception 'install_closed' using errcode = '22023';
  end if;
  if let_hops = 0 then
    let_replaced_skill_id := null;
  end if;

  select * into let_skill from public.skills as s where s.id = let_install.skill_id;

  -- What the agent has now, and its number if it's a version of this skill
  -- (after a rename it's the predecessor's, so every version counts).
  select iv.skill_version_id into let_current_version_id
  from public.skill_version_installs as iv
  where iv.fingerprint = let_install.fingerprint
  order by iv.delivered_at desc
  limit 1;

  select v.number into let_current_number
  from public.skill_versions as v
  where v.id = let_current_version_id and v.skill_id = let_install.skill_id;

  let_latest := private.latest_approved_skill_version(let_install.skill_id);
  if let_latest.id is null
    or let_latest.id = let_current_version_id
    or let_latest.number <= coalesce(let_current_number, 0)
  then
    return query select 'up_to_date', let_install.fingerprint, let_current_version_id,
      null::text, 0, null::text, null::integer, let_replaced_skill_id;
    return;
  end if;

  -- The highest tier among the approved versions skipped to. A first
  -- version has no tier and costs nothing; a blocked or held one was never
  -- delivered, so it isn't charged for.
  select case max(case v.tier when 'overhaul' then 2 when 'qualifying' then 1 else 0 end)
           when 2 then 'overhaul' when 1 then 'qualifying' else 'free' end
  into let_tier
  from public.skill_versions as v
  where v.skill_id = let_install.skill_id
    and v.status = 'approved'
    and v.number > coalesce(let_current_number, 0)
    and v.number <= let_latest.number;

  -- What it costs: 10% or 20% of the price updates pay today (the 30-day
  -- window). Exact, because prices are whole cents.
  let_price := case let_tier
    when 'overhaul' then (private.skill_update_price_credits(let_skill.id)::bigint * 20 / 100)::integer
    when 'qualifying' then (private.skill_update_price_credits(let_skill.id)::bigint * 10 / 100)::integer
    else 0
  end;

  if let_price > 0 then
    -- Consent first: an update the owner won't take isn't charged.
    if let_owner.allow_qualifying_update = 'never' then
      return query select 'declined', let_install.fingerprint, let_current_version_id,
        let_tier, 0, 'owner_never_accepts', null::integer, let_replaced_skill_id;
      return;
    end if;
    if let_owner.allow_qualifying_update = 'agent_decides' and arg_accept_qualifying is not true then
      return query select 'declined', let_install.fingerprint, let_current_version_id,
        let_tier, 0, 'needs_acceptance', null::integer, let_replaced_skill_id;
      return;
    end if;

    let_charge := let_price + private.buyer_fee_credits(let_price);
    select * into let_problem from private.skill_charge_problem(arg_agent_id, let_owner.id, let_charge);
    if let_problem.out_problem is not null then
      return query select 'unpaid', let_install.fingerprint, let_current_version_id,
        let_tier, 0, let_problem.out_problem, let_problem.out_shortfall_credits, let_replaced_skill_id;
      return;
    end if;
  end if;

  if let_price > 0 then
    let_charge_id := private.insert_skill_sale(arg_agent_id, let_owner.id, let_skill.owner_id, let_price);
  end if;

  insert into public.skill_version_installs (fingerprint, skill_version_id, transaction_id)
  values (let_install.fingerprint, let_latest.id, let_charge_id);

  return query select 'updated', let_install.fingerprint, let_latest.id, let_tier, let_charge,
    null::text, null::integer, let_replaced_skill_id;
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
    status, invocation_id, acting_agent_id, held_at
  )
  values (
    let_invocation.agent_owner_id, 'invocation', -let_credits, let_credits, let_fee,
    'hold', arg_invocation_id, let_invocation.agent_id, now()
  )
  returning id into let_transaction_id;

  return let_transaction_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.install_skill (
  arg_owner_id  text,
  arg_skill_id  text,
  arg_agent_ids text[],
  arg_user_id   uuid   DEFAULT NULL::uuid
)
  RETURNS TABLE (
    agent_id         text,
    fingerprint      text,
    skill_version_id text,
    charged_credits  integer,
    installed        boolean
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_skill public.skills;
  let_bad_agent text;
  let_new_agents integer;
  let_total bigint := 0;
  let_available bigint;
  let_agent_id text;
begin
  if arg_agent_ids is null or cardinality(arg_agent_ids) = 0 then
    raise exception 'agents_required' using errcode = '22023';
  end if;
  if arg_user_id is not null and not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  perform 1 from public.owners as o where o.id = arg_owner_id for update;

  -- Every agent is the owner's and live; from the CLI, also the member's.
  select requested.id into let_bad_agent
  from unnest(arg_agent_ids) as requested(id)
  left join public.agents as a
    on a.id = requested.id
    and a.owner_id = arg_owner_id
    and a.revoked_at is null
    and (arg_user_id is null or a.created_by_user_id = arg_user_id)
  where a.id is null
  limit 1;
  if let_bad_agent is not null then
    raise exception 'agent_not_eligible' using errcode = '42501', detail = let_bad_agent;
  end if;

  -- The whole set's charge, up front: price plus buyer fee for each agent
  -- that doesn't have the skill yet.
  select * into let_skill from public.skills as s where s.id = arg_skill_id;
  if found and let_skill.price_credits > 0 then
    select count(*) into let_new_agents
    from (select distinct unnest(arg_agent_ids) as id) as requested
    where not exists (
      select 1 from public.skill_installs as si
      where si.skill_id = arg_skill_id and si.agent_id = requested.id and si.closed_at is null
    );
    let_total := let_new_agents::bigint
      * (let_skill.price_credits + private.buyer_fee_credits(let_skill.price_credits));

    select b.available_credits into let_available
    from public.balances as b
    where b.owner_id = arg_owner_id;
    if coalesce(let_available, 0) < let_total then
      raise exception 'insufficient_funds'
        using errcode = '22023', detail = (let_total - coalesce(let_available, 0))::text;
    end if;
  end if;

  for let_agent_id in select distinct unnest(arg_agent_ids) order by 1 loop
    return query
    select let_agent_id, i.fingerprint, i.skill_version_id, i.charged_credits, i.installed
    from private.add_agent_install(let_agent_id, arg_skill_id, arg_user_id) as i;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reverse_charge (
  arg_transaction_id text,
  arg_reason         text,
  arg_reversed_by    text DEFAULT 'system'::text
)
  RETURNS TABLE (
    reversal_id             text,
    reverses_transaction_id text
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_charge public.transactions;
  let_row public.transactions;
begin
  if arg_reason is null or length(trim(arg_reason)) = 0 then
    raise exception 'reversal_reason_required' using errcode = '22023';
  end if;

  select * into let_charge from public.transactions as t where t.id = arg_transaction_id;
  if not found or let_charge.transaction_type not in ('skill_charge', 'invocation') then
    raise exception 'charge_not_found' using errcode = 'P0002';
  end if;

  -- The charge, then its earning.
  for let_row in
    select t.*
    from public.transactions as t
    where t.id = let_charge.id
       or (let_charge.transaction_type = 'skill_charge'
           and t.transaction_type = 'skill_earning'
           and t.parent_transaction_id = let_charge.id)
       or (let_charge.transaction_type = 'invocation'
           and t.transaction_type = 'earning'
           and t.invocation_id = let_charge.invocation_id)
    order by (t.id = let_charge.id) desc
  loop
    perform 1 from public.owners as o where o.id = let_row.owner_id for update;
    reversal_id := private.insert_reversal(let_row.id, arg_reason, arg_reversed_by);
    reverses_transaction_id := let_row.id;
    return next;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reverse_invocation (
  arg_invocation_id text,
  arg_reason        text,
  arg_reversed_by   text DEFAULT 'system'::text
)
  RETURNS TABLE (
    reversal_id             text,
    reverses_transaction_id text
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_charge_id text;
begin
  select t.id into let_charge_id
  from public.transactions as t
  where t.invocation_id = arg_invocation_id
    and t.transaction_type = 'invocation'
    and t.status = 'settled';

  if let_charge_id is null then
    raise exception 'nothing_to_reverse'
      using errcode = 'P0002',
            detail = 'No settled transactions for this invocation.';
  end if;

  return query select * from public.reverse_charge(let_charge_id, arg_reason, arg_reversed_by);
end;
$function$;

CREATE OR REPLACE FUNCTION public.skill_install_stats (
  arg_owner_id text,
  arg_user_id  uuid,
  arg_skill_id text DEFAULT NULL::text
)
  RETURNS TABLE (
    skill_id         text,
    skill_version_id text,
    version_number   integer,
    day              date,
    self_initiated   boolean,
    installs         bigint,
    updates          bigint,
    departures       bigint,
    earned_credits   bigint
  )
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  return query
  with
  -- The owner's versions in scope.
  versions as (
    select v.id, v.skill_id, v.number
    from public.skill_versions as v
    join public.skills as s on s.id = v.skill_id
    where s.owner_id = arg_owner_id and (arg_skill_id is null or s.id = arg_skill_id)
  ),
  -- Every install that ever received one of them. Each install's whole
  -- history is read, not just the rows in scope, so a move to another
  -- version, or to a successor skill, still counts as leaving.
  touched as (
    select distinct svi.fingerprint
    from public.skill_version_installs as svi
    join versions as v on v.id = svi.skill_version_id
  ),
  deliveries as (
    select
      svi.skill_version_id,
      svi.transaction_id,
      svi.delivered_at,
      row_number() over w = 1 as first_delivery,
      coalesce(lead(svi.delivered_at) over w, si.closed_at) as left_at,
      a.owner_id = arg_owner_id as self_initiated
    from public.skill_version_installs as svi
    join touched as t on t.fingerprint = svi.fingerprint
    join public.skill_installs as si on si.fingerprint = svi.fingerprint
    join public.agents as a on a.id = si.agent_id
    window w as (partition by svi.fingerprint order by svi.delivered_at)
  ),
  -- Arrivals on the day delivered, with the seller's earning and any
  -- reversal of it; departures on the day the install moved on.
  events as (
    select
      v.skill_id, v.id as version_id, v.number, d.self_initiated,
      (d.delivered_at at time zone 'utc')::date as event_day,
      (d.first_delivery)::int as installs,
      (not d.first_delivery)::int as updates,
      0 as departures,
      coalesce((
        select sum(t.credits)
        from public.transactions as e
        join public.transactions as t
          on t.id = e.id or (t.transaction_type = 'reversal' and t.parent_transaction_id = e.id)
        where e.transaction_type = 'skill_earning' and e.parent_transaction_id = d.transaction_id
      ), 0) as earned
    from deliveries as d
    join versions as v on v.id = d.skill_version_id
    union all
    select
      v.skill_id, v.id, v.number, d.self_initiated,
      (d.left_at at time zone 'utc')::date,
      0, 0, 1, 0
    from deliveries as d
    join versions as v on v.id = d.skill_version_id
    where d.left_at is not null
  )
  select
    e.skill_id, e.version_id, e.number, e.event_day, e.self_initiated,
    sum(e.installs)::bigint, sum(e.updates)::bigint, sum(e.departures)::bigint, sum(e.earned)::bigint
  from events as e
  group by e.skill_id, e.version_id, e.number, e.event_day, e.self_initiated
  order by e.skill_id, e.number, e.event_day, e.self_initiated;
end;
$function$;

ALTER TABLE "public"."owners"
  ADD CONSTRAINT "owners_allow_qualifying_update" CHECK ((allow_qualifying_update = ANY (ARRAY['always'::text, 'agent_decides'::text, 'never'::text])));

ALTER TABLE "public"."skill_installs"
  ADD CONSTRAINT "skill_installs_agent_id_fkey" FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE RESTRICT;

ALTER TABLE "public"."skill_installs"
  ADD CONSTRAINT "skill_installs_created_by_user_id_fkey" FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE "public"."skill_installs"
  ADD CONSTRAINT "skill_installs_skill_id_fkey" FOREIGN KEY (skill_id) REFERENCES public.skills(id) ON DELETE RESTRICT;

ALTER TABLE "public"."skill_version_installs"
  ADD CONSTRAINT "skill_version_installs_skill_version_id_fkey" FOREIGN KEY (skill_version_id) REFERENCES public.skill_versions(id) ON DELETE RESTRICT;

ALTER TABLE "public"."skill_version_installs"
  ADD CONSTRAINT "skill_version_installs_transaction_id_fkey" FOREIGN KEY (transaction_id) REFERENCES public.transactions(id) ON DELETE RESTRICT;

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_acting_agent_id_fkey" FOREIGN KEY (acting_agent_id) REFERENCES public.agents(id) ON DELETE RESTRICT;

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_acting_agent_shape" CHECK (
CASE transaction_type
    WHEN 'skill_charge'::text THEN (acting_agent_id IS NOT NULL)
    WHEN 'invocation'::text THEN true
    ELSE (acting_agent_id IS NULL)
END);

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_credits_sign" CHECK (
CASE transaction_type
    WHEN 'topup'::text THEN (credits > 0)
    WHEN 'grant'::text THEN (credits > 0)
    WHEN 'earning'::text THEN (credits > 0)
    WHEN 'skill_earning'::text THEN (credits > 0)
    WHEN 'invocation'::text THEN (credits < 0)
    WHEN 'skill_charge'::text THEN (credits < 0)
    WHEN 'payout'::text THEN (credits < 0)
    WHEN 'transfer_in'::text THEN (credits > 0)
    WHEN 'transfer_out'::text THEN (credits < 0)
    ELSE true
END);

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_fees_shape" CHECK (
CASE
    WHEN (transaction_type = ANY (ARRAY['earning'::text, 'skill_earning'::text])) THEN ((gross_credits IS NOT NULL) AND (fee_credits IS
      NOT NULL) AND (gross_credits > 0) AND (fee_credits >= 0) AND (credits = (gross_credits - fee_credits)))
    WHEN (transaction_type = 'skill_charge'::text) THEN ((gross_credits > 0) AND (fee_credits >= 0) AND (fee_credits < gross_credits) AND (credits = (- gross_credits)))
    WHEN (transaction_type = ANY (ARRAY['invocation'::text, 'payout'::text])) THEN
      (((gross_credits IS NULL) AND (fee_credits IS NULL)) OR ((gross_credits > 0) AND (fee_credits >= 0) AND (fee_credits < gross_credits) AND (credits = (- gross_credits))))
    WHEN (transaction_type = 'reversal'::text) THEN
      (((gross_credits IS NULL) AND (fee_credits IS NULL)) OR ((gross_credits < 0) AND (fee_credits <= 0) AND ((credits = (gross_credits - fee_credits)) OR (credits = (-
      gross_credits)))))
    ELSE ((gross_credits IS NULL) AND (fee_credits IS NULL))
END);

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_references_shape" CHECK (
CASE transaction_type
    WHEN 'invocation'::text THEN ((invocation_id IS NOT NULL) AND (parent_transaction_id IS NULL) AND (external_reference IS NULL))
    WHEN 'earning'::text THEN ((invocation_id IS NOT NULL) AND (parent_transaction_id IS NULL) AND (external_reference IS NULL))
    WHEN 'reversal'::text THEN ((parent_transaction_id IS NOT NULL) AND (external_reference IS NULL))
    WHEN 'transfer_in'::text THEN ((parent_transaction_id IS NOT NULL) AND (invocation_id IS NULL) AND (external_reference IS NULL))
    WHEN 'transfer_out'::text THEN ((parent_transaction_id IS NULL) AND (invocation_id IS NULL) AND (external_reference IS NULL))
    WHEN 'skill_charge'::text THEN ((parent_transaction_id IS NULL) AND (invocation_id IS NULL) AND (external_reference IS NULL))
    WHEN 'skill_earning'::text THEN ((parent_transaction_id IS NOT NULL) AND (invocation_id IS NULL) AND (external_reference IS NULL))
    WHEN 'topup'::text THEN ((invocation_id IS NULL) AND (parent_transaction_id IS NULL) AND (external_reference IS NOT NULL))
    WHEN 'payout'::text THEN ((invocation_id IS NULL) AND (parent_transaction_id IS NULL) AND ((external_reference IS NOT NULL) = (status = 'settled'::text)))
    ELSE ((invocation_id IS NULL) AND (parent_transaction_id IS NULL) AND (external_reference IS NULL))
END);

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_type_valid"
    CHECK
    ((transaction_type = ANY (ARRAY['topup'::text, 'grant'::text, 'invocation'::text, 'earning'::text, 'payout'::text, 'transfer_out'::text, 'transfer_in'::text, 'reversal'::text,
    'skill_charge'::text, 'skill_earning'::text])));

CREATE VIEW "public"."balances" WITH (security_invoker=true) AS  SELECT o.id AS owner_id,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = ANY (ARRAY['hold'::text, 'settled'::text])) AND (t.pool = 'credits'::text))), (0)::bigint) AS available_credits,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = 'settled'::text) AND (t.pool = 'credits'::text))), (0)::bigint) AS settled_credits,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = ANY (ARRAY['hold'::text, 'settled'::text])) AND (t.pool = 'earnings'::text))), (0)::bigint) AS available_earnings,
    COALESCE(sum(t.credits) FILTER (WHERE ((t.status = 'settled'::text) AND (t.pool = 'earnings'::text))), (0)::bigint) AS settled_earnings,
    COALESCE(sum(t.fee_credits) FILTER (WHERE ((t.status = 'settled'::text) AND (t.transaction_type = ANY (ARRAY['earning'::text, 'skill_earning'::text])))), (0)::bigint) AS lifetime_fee_credits
   FROM (public.owners o
     LEFT JOIN ( SELECT tx.id,
            tx.owner_id,
            tx.transaction_type,
            tx.credits,
            tx.gross_credits,
            tx.fee_credits,
            tx.status,
            tx.invocation_id,
            tx.acting_agent_id,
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
                    WHEN (tx.transaction_type = ANY (ARRAY['topup'::text, 'grant'::text, 'invocation'::text, 'skill_charge'::text, 'transfer_in'::text])) THEN 'credits'::text
                    WHEN (tx.transaction_type = ANY (ARRAY['earning'::text, 'skill_earning'::text, 'payout'::text, 'transfer_out'::text])) THEN 'earnings'::text
                    WHEN (tx.transaction_type = 'reversal'::text) THEN
                    CASE
                        WHEN (parent.transaction_type = ANY (ARRAY['topup'::text, 'grant'::text, 'invocation'::text, 'skill_charge'::text, 'transfer_in'::text])) THEN 'credits'::text
                        ELSE 'earnings'::text
                    END
                    ELSE NULL::text
                END AS pool
           FROM (public.transactions tx
             LEFT JOIN public.transactions parent ON ((parent.id = tx.parent_transaction_id)))) t ON ((t.owner_id = o.id)))
  GROUP BY o.id;

CREATE INDEX skill_installs_agent_id_idx ON public.skill_installs USING btree (agent_id);

CREATE INDEX skill_installs_created_by_user_id_idx ON public.skill_installs USING btree (created_by_user_id);

CREATE UNIQUE INDEX skill_installs_one_live_idx ON public.skill_installs USING btree (skill_id, agent_id)
  WHERE (closed_at IS NULL);

CREATE INDEX skill_version_installs_fingerprint_idx ON public.skill_version_installs USING btree (fingerprint, delivered_at DESC);

CREATE INDEX skill_version_installs_skill_version_id_idx ON public.skill_version_installs USING btree (skill_version_id);

CREATE INDEX transactions_acting_agent_idx ON public.transactions USING btree (acting_agent_id, created_at)
  WHERE (acting_agent_id IS NOT NULL);

CREATE UNIQUE INDEX transactions_one_earning_per_charge_idx ON public.transactions USING btree (parent_transaction_id)
  WHERE (transaction_type = 'skill_earning'::text);

CREATE POLICY "skill_installs_select_member" ON "public"."skill_installs"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.agents a
  WHERE ((a.id = skill_installs.agent_id) AND public.is_member(a.owner_id)))));

COMMENT ON FUNCTION "private"."insert_reversal"(text, text, text, integer) IS 'One reversal row against one settled row. Private: use public.reverse_charge, which reverses a charge and its earning together.';

COMMENT ON TABLE "public"."skill_installs" IS 'One skill on one agent, keyed by the fingerprint its copy carries. The current version is the newest skill_version_installs row.';

COMMENT ON TABLE "public"."skill_version_installs" IS 'Each version an install received, never edited. The newest row is what the agent has now.';

COMMENT ON VIEW "public"."balances" IS 'Derived balances per owner. Available counts open holds; settled does not. Never cached, never stored.';

REVOKE ALL ON FUNCTION "private"."add_agent_install"(text, text, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."add_agent_install"(text, text, uuid) TO "postgres";

REVOKE ALL ON FUNCTION "private"."insert_skill_sale"(text, text, text, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."insert_skill_sale"(text, text, text, integer) TO "postgres";

REVOKE ALL ON FUNCTION "private"."latest_approved_skill_version"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."latest_approved_skill_version"(text) TO "postgres";

REVOKE ALL ON FUNCTION "private"."skill_charge_problem"(text, text, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."skill_charge_problem"(text, text, integer) TO "postgres";

REVOKE ALL ON FUNCTION "public"."deliver_skill_update"(text, text, boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."deliver_skill_update"(text, text, boolean) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."install_skill"(text, text, text[], uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."install_skill"(text, text, text[], uuid) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."reverse_charge"(text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."reverse_charge"(text, text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."skill_install_stats"(text, uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."skill_install_stats"(text, uuid, text) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."skill_installs" TO "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."skill_version_installs" TO "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."balances" TO "anon", "authenticated", "postgres", "service_role";

ALTER TABLE "public"."skill_version_installs"
  ADD CONSTRAINT "skill_version_installs_fingerprint_fkey" FOREIGN KEY (fingerprint) REFERENCES public.skill_installs(fingerprint) ON DELETE RESTRICT;

CREATE POLICY "skill_version_installs_select_member" ON "public"."skill_version_installs"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM (public.skill_installs si
     JOIN public.agents a ON ((a.id = si.agent_id)))
  WHERE ((si.fingerprint = skill_version_installs.fingerprint) AND public.is_member(a.owner_id)))));
