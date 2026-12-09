-- Installing skills on agents and charging for them (spec, "Installs",
-- "Update pricing", "Consent").
--
--   install_skill            installs a skill on one agent or several, all
--                            or none, charging the install price for each:
--                            an agent installing it itself through
--                            get_skill, or a member installing on their
--                            agents from the CLI.
--   skill_install_stats      a seller's install and update counts, by
--                            version and day.
--   deliver_skill_update     an agent with an install asks for the latest
--                            version. Charges by the update tier, as the
--                            owner's consent setting allows.
--   record_skill_check_in    counts a check for an update on the version a
--                            copy has: a usage estimate.
--   transaction_skills       the skill behind each skill row in a member's
--                            ledger, for the transactions page.
--
-- MONEY. A paid install or update writes two rows in one transaction, both
-- settled at once (Q9): the buyer's skill_charge, the price plus the buyer
-- fee, naming the agent that spent it, and the skill owner's skill_earning,
-- the price less the provider fee, pointing to the charge
-- (parent_transaction_id). The delivery row (skill_version_installs) points
-- to the charge in turn, so the ledger carries nothing about skills.
-- Earnings then follow the usual 14-day hold and monthly payout. A free
-- delivery writes no money row.
--
-- An owner's own agents pay for its skills like anyone's: the money goes
-- from the owner back to itself, less Varis's fees. Such a sale is told apart
-- by its two rows sharing an owner_id, never by a stored flag.
--
-- LOCKING. Every function that charges locks the buyer's owner row first,
-- `for update`, as grants and top-ups do, so two charges can't both pass the
-- balance check. The spend limits (per call and daily, which counts skill
-- charges) and the balance are checked under that lock.
--
-- All are service_role only. The routes derive the agent from its credential
-- and the user from their token; nothing here trusts a body.

-- The newest approved version of a skill: what an install or update
-- delivers. Null when no version is approved.
create or replace function private.latest_approved_skill_version(arg_skill_id text)
returns public.skill_versions
language sql
stable
set search_path = public, pg_temp
as $$
  select v.*
  from public.skill_versions as v
  where v.skill_id = arg_skill_id and v.status = 'approved'
  order by v.number desc
  limit 1;
$$;

revoke all on function private.latest_approved_skill_version(text) from public;

-- Why the agent can't pay `arg_charge_credits` now, or nulls when it can:
-- a violated spend limit's code, or insufficient_funds with the shortfall.
-- The caller holds the owner lock.
create or replace function private.skill_charge_problem(
  arg_agent_id text,
  arg_owner_id text,
  arg_charge_credits integer,
  out out_problem text,
  out out_shortfall_credits integer
)
language plpgsql
stable
set search_path = public, private, pg_temp
as $$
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
$$;

revoke all on function private.skill_charge_problem(text, text, integer) from public;

-- Writes a paid skill sale and returns the charge's ID, for the delivery
-- row to point to: the buyer's charge, the price plus the buyer fee, made
-- by `arg_agent_id`, and the skill owner's earning, the price less the
-- provider fee, pointing to that charge.
create or replace function private.insert_skill_sale(
  arg_agent_id text,
  arg_buyer_owner_id text,
  arg_seller_owner_id text,
  arg_price_credits integer
)
returns text
language plpgsql
volatile
set search_path = public, private, pg_temp
as $$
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
$$;

revoke all on function private.insert_skill_sale(text, text, text, integer) from public;

-- One agent's install, the step install_skill repeats for each agent:
-- installs the skill and charges the install price. The caller holds the
-- owner lock. An agent that already has the skill gets its install back,
-- uncharged, so a retry costs nothing.
--
-- Raises:
--   agent_not_found, agent_revoked, skill_not_found
--   skill_deprecated   no new installs (Q23); DETAIL names the successor
--   skill_unavailable  no approved version yet
--   per_call_limit_exceeded, daily_limit_exceeded
--   insufficient_funds DETAIL is the shortfall in credits. The route may
--                      offer the first-action grant
--                      (grant_first_invocation_credits) and try again.
create or replace function private.add_agent_install(
  arg_agent_id text,
  arg_skill_id text,
  arg_user_id uuid
)
returns table (
  fingerprint text,
  skill_version_id text,
  charged_credits integer,
  installed boolean
)
language plpgsql
volatile
set search_path = public, private, pg_temp
as $$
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
$$;

revoke all on function private.add_agent_install(text, text, uuid) from public;

-- Installs a skill on one agent or several, all or none, under the owner
-- lock. The route derives the owner, and the agent or the member, from the
-- credential; nothing here trusts a body.
--
--   get_skill   arg_agent_ids is the calling agent alone, arg_user_id null:
--               the agent installs the skill itself.
--   the CLI     arg_user_id is the member. They must belong to the owner,
--               and every agent must be one of their live agents there
--               (spec, "CLI"). Each install records them.
--
-- The charge for every agent that doesn't have the skill yet is checked
-- against the balance first, so a shortfall is reported for the whole set;
-- then each install checks its own agent's spend limits. Any raise rolls
-- every install back.
--
-- Raises not_a_member, agents_required, agent_not_eligible (DETAIL names the
-- agent), insufficient_funds (DETAIL is the shortfall in credits; the route
-- may offer the first-action grant, grant_first_invocation_credits, and try
-- again), and whatever private.add_agent_install raises.
create or replace function public.install_skill(
  arg_owner_id text,
  arg_skill_id text,
  arg_agent_ids text[],
  arg_user_id uuid default null
)
returns table (
  agent_id text,
  fingerprint text,
  skill_version_id text,
  charged_credits integer,
  installed boolean
)
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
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
$$;

-- get_skill, for an agent with an install: moves it to the skill's latest
-- approved version, charging by the highest update tier among the versions
-- it skips to (spec, "Charging"), as the owner's consent allows.
--
-- First, renames: if the install's skill has a successor, the install moves
-- there free, or, when the agent already installed the successor, that
-- install takes over and this one closes (Q19). `fingerprint` in the result
-- is the install that answered, and `replaced_skill_id` the deprecated skill
-- it moved from, for the route's notice that the successor was delivered in
-- its place.
--
-- `status`:
--   up_to_date  the agent has the latest approved version.
--   updated     moved to skill_version_id; charged_credits is what it cost,
--               0 for a free update.
--   declined    a paid update the owner turned down: `problem` is
--               owner_never_accepts, or needs_acceptance under
--               agent_decides without arg_accept_qualifying.
--   unpaid      a paid update the agent can't pay for: `problem` is
--               insufficient_funds (shortfall_credits set) or a spend
--               limit's code.
-- Unless updated, skill_version_id is the version the agent already has:
-- the last one paid for, which the route delivers with a notice.
--
-- Raises install_not_found, fingerprint_mismatch (the install is another
-- agent's: the route offers this agent its own), and install_closed.
create or replace function public.deliver_skill_update(
  arg_agent_id text,
  arg_fingerprint text,
  arg_accept_qualifying boolean default null
)
returns table (
  status text,
  fingerprint text,
  skill_version_id text,
  tier text,
  charged_credits integer,
  problem text,
  shortfall_credits integer,
  replaced_skill_id text
)
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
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
$$;

-- Someone checked a skill copy for an update with its fingerprint (VARIS.md
-- asks the agent to, before each task with the skill): add one to the
-- usage count of the version the copy has now, its newest delivery.
--
-- Counted before anyone checks whose fingerprint it is. A copy that an agent
-- took from another and is turned away for is still a copy in use, and the
-- creator should see it. An unknown fingerprint counts nothing.
create or replace function public.record_skill_check_in(arg_fingerprint text)
returns void
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  update public.skill_version_installs as svi
  set usage_count = svi.usage_count + 1
  where svi.id = (
    select newest.id
    from public.skill_version_installs as newest
    where newest.fingerprint = arg_fingerprint
    order by newest.delivered_at desc
    limit 1
  );
$$;


-- A seller's installs and updates, for the dashboard: counts only, never
-- which agent or member installed what, so sellers see their skills' use
-- without reading other owners' rows (the table policies stay buyer-only).
--
-- One row per skill version, per UTC day, per kind of buyer:
--   installs        installs whose first delivery was this version
--   updates         installs that moved to this version from an earlier
--                   one, including installs moved here from a renamed skill
--   departures      installs that left this version: moved to a later one,
--                   or closed by a rename
--   earned_credits  what the seller earned on those deliveries, net of the
--                   provider fee and of any reversal
--   self_initiated  the buyer is the seller's own owner, so its own agents'
--                   purchases can be told from outside demand
--
-- Everything a chart needs is a sum over these rows: installs over time
-- (installs), the installs on each version now (installs + updates -
-- departures, all days), how fast an update is taken up (updates on the
-- new version by day), and revenue by version or day. Whatever the UI
-- becomes, it reads this.
--
-- arg_skill_id narrows it to one skill; null means all the owner's skills.
-- Raises not_a_member unless arg_user_id belongs to the owner.
create or replace function public.skill_install_stats(
  arg_owner_id text,
  arg_user_id uuid,
  arg_skill_id text default null
)
returns table (
  skill_id text,
  skill_version_id text,
  version_number integer,
  day date,
  self_initiated boolean,
  installs bigint,
  updates bigint,
  departures bigint,
  earned_credits bigint
)
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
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
$$;


-- skill_version_usage: how often each of a skill's versions was checked for
-- an update, summed over every copy's deliveries on it
-- (skill_version_installs.usage_count), for the owner's members on
-- /a/skills. Versions never checked are left out. Raises not_a_member.
create or replace function public.skill_version_usage(
  arg_skill_id text,
  arg_user_id uuid
)
returns table (
  skill_version_id text,
  usage_count bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  let_owner_id text;
begin
  select s.owner_id into let_owner_id from public.skills as s where s.id = arg_skill_id;
  if let_owner_id is null or not public.is_member(let_owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  return query
  select svi.skill_version_id, sum(svi.usage_count)::bigint
  from public.skill_version_installs as svi
  join public.skill_versions as v on v.id = svi.skill_version_id
  where v.skill_id = arg_skill_id and svi.usage_count > 0
  group by svi.skill_version_id;
end;
$$;

-- transaction_skills: which skill and version each of these ledger rows was
-- for, for the transactions page and the dashboard's recent activity.
--
-- RLS can't answer this from the browser on either side of a sale: the
-- buyer can't read another owner's skills, and the seller can't read the
-- buyer's deliveries (skill_version_installs). Both reach the skill the same
-- way: through the charge, which the delivery points to.
--
--   skill_charge   the row is the charge.
--   skill_earning  its parent is the charge.
--   reversal       its parent is one of the two above.
--
-- Rows of any other type, and rows of owners the user doesn't belong to,
-- are left out rather than refused, so a page of mixed rows asks once.
-- skill_handle is null while the seller has no slug.
create or replace function public.transaction_skills(
  arg_transaction_ids text[],
  arg_user_id uuid
)
returns table (
  transaction_id text,
  skill_id text,
  skill_name text,
  skill_handle text,
  version_number integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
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
$$;
