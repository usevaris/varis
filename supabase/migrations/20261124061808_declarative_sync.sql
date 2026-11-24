SET local check_function_bodies = off;

ALTER TABLE "private"."skill_intakes"
  DROP CONSTRAINT "skill_intakes_repo_url_github";

DROP FUNCTION "public"."submit_skill_intake"(text, text, text, text, text, text, text);

ALTER TABLE "private"."skill_intakes"
  DROP COLUMN "repo_url";

ALTER TABLE "private"."skill_intakes"
  ADD COLUMN "github_url" text NOT NULL;

CREATE OR REPLACE FUNCTION public.submit_skill_intake (
  arg_email         text,
  arg_name          text,
  arg_charge_intent text,
  arg_github_url    text,
  arg_utm_source    text DEFAULT NULL::text,
  arg_utm_medium    text DEFAULT NULL::text,
  arg_utm_campaign  text DEFAULT NULL::text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
declare
  let_email text := lower(trim(arg_email));
  let_name text := trim(arg_name);
  let_github_url text := trim(arg_github_url);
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

  if let_github_url is null
    or let_github_url !~ '^https://github\.com/[A-Za-z0-9][A-Za-z0-9-]{0,38}$'
  then
    raise exception 'github_url' using errcode = '22023';
  end if;

  insert into private.skill_intakes as si (
    email, name, charge_intent, github_url, utm_source, utm_medium, utm_campaign
  )
  values (
    let_email, let_name, arg_charge_intent, let_github_url,
    let_utm_source, let_utm_medium, let_utm_campaign
  )
  on conflict (email) do update
  set
    name = excluded.name,
    charge_intent = excluded.charge_intent,
    github_url = excluded.github_url,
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
$function$;

ALTER TABLE "private"."skill_intakes"
  ADD CONSTRAINT "skill_intakes_github_url_profile" CHECK ((github_url ~ '^https://github\.com/[A-Za-z0-9][A-Za-z0-9-]{0,38}$'::text));

COMMENT ON FUNCTION "public"."submit_skill_intake"(text, text, text, text, text, text, text) IS 'Records an intake form submission, one row per email. Returns created or updated.';

REVOKE ALL ON FUNCTION "public"."submit_skill_intake"(text, text, text, text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."submit_skill_intake"(text, text, text, text, text, text, text) TO "postgres", "service_role";
