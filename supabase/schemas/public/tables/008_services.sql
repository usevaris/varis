-- services: what a provider publishes.
--
-- slug is unique per owner, not globally. Invocations carry the service id;
-- slug is the stable handle the SDK registry and `varis publish` key on, so a
-- republish updates a service rather than creating a second one.
--
-- Categories live in service_category_assignments. A service can belong to
-- several at once, so there is no category column here.
create table public.services (
  id text primary key default private.generate_id('srvc'),
  owner_id text not null references public.owners(id) on delete cascade,
  -- The developer who first published the service. Attribution only, never
  -- authorization: owner_id decides who controls the row. Set on insert and
  -- never changed by a republish; a future versions table records who
  -- published each version. No on delete action, so deleting a user who
  -- published a service fails rather than orphaning the attribution.
  --
  -- Defaults to auth.uid() for the dashboard's browser insert of a draft. The
  -- insert policy rejects any other value, and services_guard_update rejects
  -- any change after insert. publish_service passes it explicitly, because it
  -- runs as service_role and auth.uid() is null there.
  created_by_user_id uuid not null default auth.uid()
    references public.users (id),
  slug text not null,
  name text not null,
  description text not null default '',
  -- How an agent should use the service, when the input alone doesn't say:
  -- another service to call first, or where a value comes from. Agents read
  -- it in discovery. Null when the provider gave none; never blank, so there
  -- is one way to say "none" (services_instructions_valid).
  instructions text,
  -- What shape of thing this is, as opposed to what domain it is about.
  -- Categories answer the domain question and live in their own junction table.
  -- A market data feed is service_type 'data' with categories finance, media,
  -- and politics.
  --
  -- A constraint rather than a lookup table: this is a closed platform
  -- taxonomy, not a list providers extend. Once the SDK ships, this value sits
  -- in every published service definition, so adding a value is safe and
  -- renaming one is not.
  service_type text not null,

  input_schema jsonb not null,
  output_schema jsonb not null,
  endpoint_url text not null,
  -- How the gateway calls endpoint_url. Agents always POST /v1/invoke; this is
  -- the provider-facing half. A GET carries the input as a query string, so a
  -- GET service's input_schema must be flat. That rule is enforced at publish,
  -- in TypeScript, because it needs a JSON Schema walk.
  method text not null default 'GET',
  -- Integers only. Zero is a free service.
  price_credits integer not null default 0,
  -- Column only. No resolver in the MVP.
  version text not null default '1.0.0',
  status text not null default 'draft',

  -- Digest of the fields that define the service. publish_service compares
  -- against it and returns early when nothing changed, which is what makes
  -- `varis publish` a no-op when nothing in the service definition moved.
  --
  -- This is also the key a version-history table would archive on, if one gets
  -- built after the MVP. Storing it now costs one column and keeps that door
  -- open without building the resolver.
  content_hash text,
  -- Last time the content actually changed. Distinct from updated_at, which
  -- moves on any write.
  published_at timestamptz,

  -- Full-text search over name and description, maintained by Postgres.
  --
  -- `generated always as ... stored` means this is recomputed on every insert
  -- and update and can never be written directly, so it cannot drift from the
  -- text it indexes.
  --
  -- setweight is why this beats `ilike`: a hit in name ranks above a hit in
  -- description, so a service CALLED "Weather with rainfall" outranks a trip
  -- planner that merely mentions weather. Weights run A to D; two are enough.
  --
  -- The 'english' config is baked in because a generated column must be
  -- immutable. Changing it later drops and recreates the column, rebuilding
  -- every row.
  search_vector tsvector generated always as (
    setweight(to_tsvector('english', coalesce(name, '')), 'A')
    || setweight(to_tsvector('english', coalesce(description, '')), 'B')
  ) stored,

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
  -- A GET service's input becomes the query string, so a query baked into the
  -- endpoint would collide with it. Enforced here as well as in the API
  -- because dashboard drafts write this column straight from the browser.
  constraint services_endpoint_no_query
    check (position('?' in endpoint_url) = 0 and position('#' in endpoint_url) = 0),
  constraint services_method_valid
    check (method in ('GET', 'POST')),
  constraint services_instructions_valid
    check (
      instructions is null
      or (instructions ~ '\S' and char_length(instructions) <= 2000)
    ),
  constraint services_slug_format
    check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$')
);

create index services_owner_idx on public.services (owner_id);

-- Backs the foreign key, so deleting a user does not scan services.
create index services_created_by_user_idx
  on public.services (created_by_user_id);

create index services_owner_published_idx
  on public.services (owner_id)
  where status = 'published';

create index services_published_idx on public.services (id)
  where status = 'published';

-- Discovery filters and sorts by type, so it gets its own index rather than
-- riding the owner index.
create index services_type_idx on public.services (service_type)
  where status = 'published';

-- GIN, not btree. A btree indexes whole values in sorted order, which is
-- useless when one row holds forty words. GIN indexes each stem separately and
-- points back at the rows containing it.
--
-- GIN writes are slower than btree writes, which does not matter here:
-- services are written on publish and read on every search.
create index services_search_vector_idx
  on public.services using gin (search_vector);

comment on table public.services is
  'Published capabilities. One endpoint, one price, one input and output schema.';

comment on column public.services.search_vector is
  'Generated from name (weight A) and description (weight B). Never written directly.';