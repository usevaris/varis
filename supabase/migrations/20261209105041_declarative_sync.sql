SET local check_function_bodies = off;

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
  charge_id text;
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
    charge_id := private.insert_skill_sale(
      arg_agent_id, let_agent.owner_id, let_skill.owner_id, let_skill.price_credits
    );
  end if;

  insert into public.skill_version_installs (fingerprint, skill_version_id, transaction_id)
  values (let_install.fingerprint, let_version.id, charge_id);

  return query select let_install.fingerprint, let_version.id, let_charge, true;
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
  charge_id text;
begin
  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits, status,
    acting_agent_id, completed_at
  )
  values (
    arg_buyer_owner_id, 'skill_charge', -(arg_price_credits + let_buyer_fee),
    arg_price_credits + let_buyer_fee, let_buyer_fee, 'settled', arg_agent_id, now()
  )
  returning id into charge_id;

  insert into public.transactions (
    owner_id, transaction_type, credits, gross_credits, fee_credits, status,
    parent_transaction_id, completed_at
  )
  values (
    arg_seller_owner_id, 'skill_earning', arg_price_credits - let_provider_fee,
    arg_price_credits, let_provider_fee, 'settled', charge_id, now()
  );

  return charge_id;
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
  charge_id text;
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
    charge_id := private.insert_skill_sale(arg_agent_id, let_owner.id, let_skill.owner_id, let_price);
  end if;

  insert into public.skill_version_installs (fingerprint, skill_version_id, transaction_id)
  values (let_install.fingerprint, let_latest.id, charge_id);

  return query select 'updated', let_install.fingerprint, let_latest.id, let_tier, let_charge,
    null::text, null::integer, let_replaced_skill_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.transaction_skills (
  arg_transaction_ids text[],
  arg_user_id         uuid
)
  RETURNS TABLE (
    transaction_id text,
    skill_id       text,
    skill_name     text,
    skill_handle   text,
    version_number integer
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  with visible as (
    select t.id, t.transaction_type, t.parent_transaction_id
    from public.transactions as t
    where t.id = any (arg_transaction_ids)
      and public.is_member(t.owner_id, arg_user_id)
  ),
  charges as (
    select v.id,
      case
        when v.transaction_type = 'skill_charge' then v.id
        when v.transaction_type = 'skill_earning' then v.parent_transaction_id
        when p.transaction_type = 'skill_charge' then p.id
        when p.transaction_type = 'skill_earning' then p.parent_transaction_id
      end as charge_id
    from visible as v
    left join public.transactions as p
      on v.transaction_type = 'reversal' and p.id = v.parent_transaction_id
  )
  select c.id, s.id, s.name,
    case when o.slug is null then null else o.slug || '/' || s.name end,
    sv.number
  from charges as c
  join public.skill_version_installs as svi on svi.transaction_id = c.charge_id
  join public.skill_versions as sv on sv.id = svi.skill_version_id
  join public.skills as s on s.id = sv.skill_id
  join public.owners as o on o.id = s.owner_id;
$function$;

REVOKE ALL ON FUNCTION "public"."transaction_skills"(text[], uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."transaction_skills"(text[], uuid) TO "anon", "authenticated", "postgres", "service_role";
