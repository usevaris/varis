SET local check_function_bodies = off;

DROP FUNCTION "public"."join_waitlist"(text, text, text, text, text);

DROP TABLE "private"."waitlist";

CREATE TABLE "private"."skill_intakes" (
  "id"            bigint                   GENERATED ALWAYS AS IDENTITY NOT NULL,
  "email"         text                     NOT NULL,
  "name"          text                     NOT NULL,
  "charge_intent" text                     NOT NULL,
  "repo_url"      text                     NOT NULL,
  "utm_source"    text,
  "utm_medium"    text,
  "utm_campaign"  text,
  "created_at"    timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"    timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "skill_intakes_charge_intent_known" CHECK ((charge_intent = ANY (ARRAY['yes'::text, 'maybe'::text, 'no'::text]))),
  CONSTRAINT "skill_intakes_email_length" CHECK (((char_length(email) >= 3) AND (char_length(email) <= 254))),
  CONSTRAINT "skill_intakes_email_normalised" CHECK ((email = lower(TRIM(BOTH FROM email)))),
  CONSTRAINT "skill_intakes_email_unique" UNIQUE (email),
  CONSTRAINT "skill_intakes_name_length" CHECK (((char_length(name) >= 1) AND (char_length(name) <= 100))),
  CONSTRAINT "skill_intakes_name_trimmed" CHECK ((name = TRIM(BOTH FROM name))),
  CONSTRAINT "skill_intakes_pkey" PRIMARY KEY (id),
  CONSTRAINT "skill_intakes_repo_url_github"
    CHECK (((repo_url ~ '^https://github\.com/[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$'::text) AND (repo_url !~ '/\.{1,2}$'::text))),
  CONSTRAINT "skill_intakes_updated_after_created" CHECK ((updated_at >= created_at)),
  CONSTRAINT "skill_intakes_utm_campaign_length" CHECK ((char_length(utm_campaign) <= 100)),
  CONSTRAINT "skill_intakes_utm_medium_length" CHECK ((char_length(utm_medium) <= 100)),
  CONSTRAINT "skill_intakes_utm_source_length" CHECK ((char_length(utm_source) <= 100))
);

ALTER TABLE "private"."skill_intakes"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.submit_skill_intake (
  arg_email         text,
  arg_name          text,
  arg_charge_intent text,
  arg_repo_url      text,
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
$function$;

COMMENT ON FUNCTION "public"."submit_skill_intake"(text, text, text, text, text, text, text) IS 'Records an intake form submission, one row per email. Returns created or updated.';

COMMENT ON TABLE "private"."skill_intakes" IS 'Creators from the website intake form, one row per email. Written only through public.submit_skill_intake.';

REVOKE ALL ON FUNCTION "public"."submit_skill_intake"(text, text, text, text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."submit_skill_intake"(text, text, text, text, text, text, text) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "private"."skill_intakes" TO "postgres";
