-- skill_intakes: creators who filled in the intake form on the website.
--
-- In private, which the API does not expose, so no browser or API key reads
-- it. The only way in is public.submit_skill_intake, called by
-- POST /api/skill-intakes on service_role. Row-level security is on with no
-- policy; that advisor warning stays on purpose.
--
-- ONE CREATOR, ONE ROW. Emails are stored trimmed and lowercased, and unique.
-- A second submission with the same email updates the row's answers and
-- moves updated_at; it never adds a row.
--
-- The utm_ columns are first-touch, like public.users: the set on the first
-- submission that carried one, kept through later submissions.
create table private.skill_intakes (
  id bigint generated always as identity primary key,

  email text not null
    constraint skill_intakes_email_unique unique
    constraint skill_intakes_email_normalised check (email = lower(trim(email)))
    constraint skill_intakes_email_length check (char_length(email) between 3 and 254),

  name text not null
    constraint skill_intakes_name_trimmed check (name = trim(name))
    constraint skill_intakes_name_length check (char_length(name) between 1 and 100),

  -- The answer to "Would you charge for your skills?".
  charge_intent text not null
    constraint skill_intakes_charge_intent_known check (charge_intent in ('yes', 'maybe', 'no')),

  -- https://github.com/<owner>/<repo>, with no trailing slash, .git, or
  -- further path. Owner names are letters, digits, and hyphens, 39
  -- characters at most, starting with a letter or digit. GitHub is stricter
  -- for new accounts, but some older ones break its current rules, so this
  -- doesn't reject them. Repository names are letters, digits, '.', '_', and '-', 100
  -- characters at most, and never '.' or '..'. lib/skill-intake/validate.ts
  -- applies the same rules first.
  repo_url text not null
    constraint skill_intakes_repo_url_github check (
      repo_url ~ '^https://github\.com/[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$'
      and repo_url !~ '/\.{1,2}$'
    ),

  utm_source text
    constraint skill_intakes_utm_source_length check (char_length(utm_source) <= 100),
  utm_medium text
    constraint skill_intakes_utm_medium_length check (char_length(utm_medium) <= 100),
  utm_campaign text
    constraint skill_intakes_utm_campaign_length check (char_length(utm_campaign) <= 100),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint skill_intakes_updated_after_created check (updated_at >= created_at)
);

alter table private.skill_intakes enable row level security;

comment on table private.skill_intakes is
  'Creators from the website intake form, one row per email. Written only through public.submit_skill_intake.';
