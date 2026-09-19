-- services: what a provider publishes.
--
-- slug is unique per owner, not globally. Invocations carry the service id;
-- slug exists so the CLI can diff varis.json against what is live.
--
-- Categories live in service_category_assignments. A service can belong to
-- several at once, so there is no category column here.
create table public.services (
  id text primary key default private.generate_id('serv'),
  owner_id text not null references public.owners(id) on delete cascade,
  slug text not null,
  name text not null,
  description text not null default '',
  -- What shape of thing this is, as opposed to what domain it is about.
  -- Categories answer the domain question and live in their own junction table.
  -- A market data feed is service_type 'data' with categories finance, media,
  -- and politics.
  --
  -- A constraint rather than a lookup table: this is a closed platform
  -- taxonomy, not a list providers extend. Once the SDK ships, this value sits
  -- in every published varis.json, so adding a value is safe and renaming one
  -- is not.
  service_type text not null,

  input_schema jsonb not null,
  output_schema jsonb not null,
  endpoint_url text not null,
  -- Integers only. Zero is a free service.
  price_credits integer not null default 0,
  -- Column only. No resolver in the MVP.
  version text not null default '1.0.0',
  status text not null default 'draft',

  -- Digest of the fields that define the service. publish_service compares
  -- against it and returns early when nothing changed, which is what makes
  -- `varis publish` a no-op on an unchanged varis.json.
  --
  -- This is also the key a version-history table would archive on, if one gets
  -- built after the MVP. Storing it now costs one column and keeps that door
  -- open without building the resolver.
  content_hash text,
  -- Last time the content actually changed. Distinct from updated_at, which
  -- moves on any write.
  published_at timestamptz,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint services_slug_per_owner unique (owner_id, slug),
  constraint services_price_non_negative check (price_credits >= 0),
  constraint services_status_valid
    check (status in ('draft', 'published', 'disabled')),
   constraint services_type_valid
    check (service_type in (
      'data', 'content', 'tool', 'skill', 'compute',
      'memory', 'storage', 'model', 'messaging'
    )),
  -- Without this a provider can register an http endpoint and the gateway
  -- ships request bodies in plaintext.
  constraint services_endpoint_https
    check (endpoint_url like 'https://%'),
  constraint services_slug_format
    check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$')
);

create index services_owner_idx on public.services (owner_id);

create index services_owner_published_idx
  on public.services (owner_id)
  where status = 'published';

create index services_published_idx on public.services (id)
  where status = 'published';

-- Discovery filters and sorts by type, so it gets its own index rather than
-- riding the owner index.
create index services_type_idx on public.services (service_type)
  where status = 'published';

comment on table public.services is
  'Published capabilities. One endpoint, one price, one input and output schema.';