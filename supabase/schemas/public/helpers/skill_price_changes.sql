-- skill_price_change_recipients: who to tell when a skill's price changes
-- (spec, "Price changes"; N5), and what to tell them.
--
-- A new price reaches new installs at once and updates 30 days after the
-- change (private.skill_update_price_credits), so each person whose agents
-- have the skill hears about it. One row per person: the user who added each
-- affected agent, with the names of their agents that have a live install,
-- so a person with three such agents gets one email listing all three.
--
-- Left out: the skill owner's own agents, since the owner made the change;
-- revoked agents and closed installs, which receive no updates; and agents
-- whose user has gone.
--
-- The charges include the buyer fee, worked out by private.buyer_fee_credits,
-- the one place the rate lives, so the email quotes what an agent pays.
-- changed_at is the change's own moment, for the email's date and for an
-- idempotency key that keeps a retried push from mailing twice.
-- service_role only.
create or replace function public.skill_price_change_recipients(
  arg_skill_id text,
  arg_from_credits integer,
  arg_to_credits integer
)
returns table (
  user_id uuid,
  email text,
  first_name text,
  workspace_name text,
  handle text,
  agent_names text[],
  from_charge_credits integer,
  to_charge_credits integer,
  changed_at timestamptz
)
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select
    u.id,
    u.email,
    u.first_name,
    buyer.name,
    coalesce(seller.slug || '/' || s.name, s.name),
    array_agg(a.name order by a.name),
    arg_from_credits + private.buyer_fee_credits(arg_from_credits),
    arg_to_credits + private.buyer_fee_credits(arg_to_credits),
    coalesce(s.price_changed_at, now())
  from public.skills as s
  join public.owners as seller on seller.id = s.owner_id
  join public.skill_installs as si on si.skill_id = s.id and si.closed_at is null
  join public.agents as a on a.id = si.agent_id and a.revoked_at is null and a.owner_id <> s.owner_id
  join public.owners as buyer on buyer.id = a.owner_id
  join public.users as u on u.id = a.created_by_user_id
  where s.id = arg_skill_id
  group by u.id, u.email, u.first_name, buyer.name, seller.slug, s.name, s.price_changed_at;
$$;

comment on function public.skill_price_change_recipients(text, integer, integer) is
  'Each person whose agents have a skill whose price changed, with those agents and the old and new charges.';
