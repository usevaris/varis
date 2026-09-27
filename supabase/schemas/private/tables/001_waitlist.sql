-- waitlist: emails from the form on the marketing page.
--
-- In private, which the API does not expose, so no browser or API key reads
-- it. The only way in is public.join_waitlist, called by the page's server
-- action on service_role.
--
-- Emails are stored trimmed and lowercased, and unique, so a second sign-up
-- with the same address adds nothing and sends no second email.
--
-- Location comes from Vercel's geolocation headers on the sign-up request:
-- x-vercel-ip-country, x-vercel-ip-country-region, and x-vercel-ip-city. It
-- answers where sign-ups come from without storing an IP address. Null when
-- the request carried no such header, as in local development.
--
-- ip_hash is an HMAC of the visitor's IP, keyed with a server secret, so the
-- table never holds an address and a row can't be reversed by hashing every
-- IPv4 address. It exists only for join_waitlist to count recent sign-ups from
-- one visitor.
create table private.waitlist (
  id bigint generated always as identity primary key,
  email text not null
    constraint waitlist_email_unique unique
    constraint waitlist_email_normalised check (email = lower(trim(email)))
    constraint waitlist_email_length check (char_length(email) between 3 and 254),
  -- ISO 3166-1 alpha-2, for example 'NG'.
  country_code text
    constraint waitlist_country_code_format check (country_code ~ '^[A-Z]{2}$'),
  -- The region part of an ISO 3166-2 code, for example 'LA' for Lagos.
  region text
    constraint waitlist_region_format check (region ~ '^[A-Z0-9]{1,3}$'),
  city text
    constraint waitlist_city_length check (char_length(city) between 1 and 128),
  ip_hash text not null
    constraint waitlist_ip_hash_format check (ip_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

-- The per-visitor rate limit looks up recent sign-ups by hash.
create index waitlist_ip_hash_recent_idx
  on private.waitlist (ip_hash, created_at);

-- The hourly send cap counts recent sign-ups across everyone.
create index waitlist_created_at_idx on private.waitlist (created_at);

alter table private.waitlist enable row level security;

comment on table private.waitlist is
  'Waitlist sign-ups from the marketing page, with where they came from. Written only through public.join_waitlist.';
