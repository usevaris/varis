-- submit_skill_intake: records one intake form submission in
-- private.skill_intakes.
--
-- Returns one of:
--
--   created   the email is new; the caller sends the acknowledgement
--   updated   the email was already there; its name, answer, and repo URL
--             are replaced, and nothing is sent
--
-- The caller sends the acknowledgement only on 'created', so each address
-- gets at most one, however often it submits.
--
-- Rate limits and the honeypot live in the route (POST /api/skill-intakes),
-- through public.hit_rate_limit, so this function counts nothing.
--
-- Bad input raises 22023 with the field's name as the message, for the route
-- to map to that field. The route validates first with the same rules
-- (lib/skill-intake/validate.ts), so this only fires if the two drift apart.
--
-- UTM tags go through private.clean_signup_utm, as on public.users, and are
-- first-touch: a row that already has a set keeps it.
--
-- Security definer because it writes to private. Granted to service_role
-- only.
create function public.submit_skill_intake(
  arg_email text,
  arg_name text,
  arg_charge_intent text,
  arg_repo_url text,
  arg_utm_source text default null,
  arg_utm_medium text default null,
  arg_utm_campaign text default null
)
returns text
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_email text := lower(trim(arg_email));
  let_name text := trim(arg_name);
  let_repo_url text := trim(arg_repo_url);
  let_utm_source text := private.clean_signup_utm(arg_utm_source);
  let_utm_medium text := private.clean_signup_utm(arg_utm_medium);
  let_utm_campaign text := private.clean_signup_utm(arg_utm_campaign);
  let_created boolean;
begin
  if let_email is null
    or char_length(let_email) > 254
    or let_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  then
    raise exception 'email' using errcode = '22023';
  end if;

  if let_name is null or char_length(let_name) not between 1 and 100 then
    raise exception 'name' using errcode = '22023';
  end if;

  if arg_charge_intent is null or arg_charge_intent not in ('yes', 'maybe', 'no') then
    raise exception 'charge_intent' using errcode = '22023';
  end if;

  if let_repo_url is null
    or let_repo_url !~ '^https://github\.com/[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$'
    or let_repo_url ~ '/\.{1,2}$'
  then
    raise exception 'repo_url' using errcode = '22023';
  end if;

  insert into private.skill_intakes as si (
    email, name, charge_intent, repo_url, utm_source, utm_medium, utm_campaign
  )
  values (
    let_email, let_name, arg_charge_intent, let_repo_url,
    let_utm_source, let_utm_medium, let_utm_campaign
  )
  on conflict (email) do update
  set
    name = excluded.name,
    charge_intent = excluded.charge_intent,
    repo_url = excluded.repo_url,
    -- First-touch: keep the stored set unless the row has none.
    utm_source = case when si.utm_source is null and si.utm_medium is null and si.utm_campaign is null
      then excluded.utm_source else si.utm_source end,
    utm_medium = case when si.utm_source is null and si.utm_medium is null and si.utm_campaign is null
      then excluded.utm_medium else si.utm_medium end,
    utm_campaign = case when si.utm_source is null and si.utm_medium is null and si.utm_campaign is null
      then excluded.utm_campaign else si.utm_campaign end,
    updated_at = now()
  -- xmax is 0 on a freshly inserted row and set on an updated one.
  returning (si.xmax = 0) into let_created;

  return case when let_created then 'created' else 'updated' end;
end;
$$;

comment on function public.submit_skill_intake(text, text, text, text, text, text, text) is
  'Records an intake form submission, one row per email. Returns created or updated.';
