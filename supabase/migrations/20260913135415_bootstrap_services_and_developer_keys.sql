SET local check_function_bodies = off;

CREATE TABLE "public"."developer_keys" (
  "owner_id"           text                     NOT NULL,
  "created_by_user_id" uuid                     NOT NULL,
  "name"               text                     NOT NULL,
  "secret_hash"        text                     NOT NULL,
  "display_prefix"     text                     NOT NULL,
  "scopes"             text[]                   NOT NULL DEFAULT ARRAY['services:write'::text,
  'transactions:read'::text],
  "last_used_at"       timestamp with time zone,
  "revoked_at"         timestamp with time zone,
  "revoked_by_user_id" uuid,
  "created_at"         timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "developer_keys_revocation_consistent" CHECK ((((revoked_at IS NULL) AND (revoked_by_user_id IS NULL)) OR ((revoked_at IS NOT NULL) AND (revoked_by_user_id IS
    NOT NULL)))),
  CONSTRAINT "developer_keys_scopes_not_empty" CHECK ((cardinality(scopes) > 0)),
  "id"                 text                     NOT NULL DEFAULT private.generate_id('dkey'::text),
  CONSTRAINT "developer_keys_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."developer_keys"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."service_category_assignments" (
  "service_id"    text NOT NULL,
  "category_slug" text NOT NULL,
  CONSTRAINT "service_category_assignments_pkey" PRIMARY KEY (service_id, category_slug)
);

ALTER TABLE "public"."service_category_assignments"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."services" (
  "owner_id"      text                     NOT NULL,
  "slug"          text                     NOT NULL,
  "name"          text                     NOT NULL,
  "description"   text                     NOT NULL DEFAULT ''::text,
  "service_type"  text                     NOT NULL,
  "input_schema"  jsonb                    NOT NULL,
  "output_schema" jsonb                    NOT NULL,
  "endpoint_url"  text                     NOT NULL,
  "price_credits" integer                  NOT NULL DEFAULT 0,
  "version"       text                     NOT NULL DEFAULT '1.0.0'::text,
  "status"        text                     NOT NULL DEFAULT 'draft'::text,
  "content_hash"  text,
  "published_at"  timestamp with time zone,
  "created_at"    timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"    timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "services_endpoint_https" CHECK ((endpoint_url ~~ 'https://%'::text)),
  CONSTRAINT "services_price_non_negative" CHECK ((price_credits >= 0)),
  CONSTRAINT "services_slug_format" CHECK ((slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'::text)),
  CONSTRAINT "services_slug_per_owner" UNIQUE (owner_id, slug),
  CONSTRAINT "services_status_valid" CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text, 'disabled'::text]))),
  CONSTRAINT "services_type_valid"
    CHECK
    ((service_type = ANY (ARRAY['data'::text, 'content'::text, 'tool'::text, 'skill'::text, 'compute'::text, 'memory'::text, 'storage'::text, 'model'::text, 'messaging'::text]))),
  "id"            text                     NOT NULL DEFAULT private.generate_id('serv'::text),
  CONSTRAINT "services_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."services"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.create_developer_key (
  arg_owner_id           text,
  arg_name               text,
  arg_created_by_user_id uuid
)
  RETURNS TABLE (
    key_id         text,
    secret         text,
    display_prefix text
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private'
  AS $function$
declare
  let_key_id text;
  let_secret text;
  let_display_prefix text;
  let_active integer;
  let_name text;
begin
  if not public.is_member(arg_owner_id, arg_created_by_user_id) then
    raise exception 'user % is not a member of owner %',
      arg_created_by_user_id, arg_owner_id using errcode = '42501';
  end if;

  let_name := trim(arg_name);
  if let_name = '' then
    raise exception 'key name cannot be empty' using errcode = '22023';
  end if;

  select count(*) into let_active
  from public.developer_keys
  where owner_id = arg_owner_id and revoked_at is null;

  if let_active >= 10 then
    raise exception 'owner % already has 10 active keys', arg_owner_id
      using errcode = '54000';
  end if;

  let_secret := private.generate_secret('sk');

  -- Shows the prefix plus the first few random characters. Check this against
  -- the real output of generate_secret before trusting the number.
  let_display_prefix := substr(let_secret, 1, 11);

  insert into public.developer_keys (
    owner_id, created_by_user_id, name, secret_hash, display_prefix
  )
  values (
    arg_owner_id, arg_created_by_user_id, let_name,
    private.hash_secret(let_secret), let_display_prefix
  )
  returning id into let_key_id;

  return query select let_key_id, let_secret, let_display_prefix;
end;
$function$;

CREATE OR REPLACE FUNCTION public.publish_service (
  arg_owner_id       text,
  arg_slug           text,
  arg_name           text,
  arg_description    text,
  arg_service_type   text,
  arg_category_slugs text[],
  arg_input_schema   jsonb,
  arg_output_schema  jsonb,
  arg_endpoint_url   text,
  arg_price_credits  integer,
  arg_version        text    DEFAULT '1.0.0'::text,
  arg_status         text    DEFAULT 'published'::text
)
  RETURNS TABLE (
    service_id text,
    created    boolean,
    unchanged  boolean
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'extensions', 'private'
  AS $function$
declare
  let_service_id text;
  let_created boolean;
  let_content_hash text;
  let_existing_hash text;
  let_description text;
  let_sorted_slugs text[];
begin
   if coalesce(arg_input_schema->>'type', '') not in ('object', 'array')
     or coalesce(arg_output_schema->>'type', '') not in ('object', 'array') then
    raise exception 'input_schema and output_schema must declare a type'
      using errcode = '22023';
  end if;

  if arg_category_slugs is null or cardinality(arg_category_slugs) = 0 then
    raise exception 'a service needs at least one category'
      using errcode = '22023';
  end if;

  let_description := coalesce(arg_description, '');

  -- Sort the slugs so ['media','finance'] and ['finance','media'] hash the
  -- same. Without this, reordering a list in varis.json reads as a change.
  select array_agg(s order by s) into let_sorted_slugs
  from unnest(arg_category_slugs) as s;

  -- jsonb normalizes key order, so two schemas written in a different order
  -- hash identically. Array order inside a schema is not normalized: a
  -- `required` list reordered by hand still reads as a change. That is a known
  -- false positive and it is cheaper than canonicalizing JSON Schema.
  let_content_hash := encode(
    digest(
      concat_ws(
        E'\n',
        trim(arg_name),
        let_description,
        arg_service_type,
        arg_input_schema::text,
        arg_output_schema::text,
        arg_endpoint_url,
        arg_price_credits::text,
        arg_version,
        arg_status,
        array_to_string(let_sorted_slugs, ',')
      ),
      'sha256'
    ),
    'hex'
  );

  select id, content_hash into let_service_id, let_existing_hash
  from public.services
  where owner_id = arg_owner_id and slug = arg_slug;

  -- Nothing changed, so write nothing. updated_at stays where it was, which
  -- keeps it meaningful.
  if let_service_id is not null and let_existing_hash = let_content_hash then
    return query select let_service_id, false, true;
    return;
  end if;

  insert into public.services (
    owner_id, slug, name, description, service_type,
    input_schema, output_schema, endpoint_url, price_credits, version, status,
    content_hash, published_at
  )
  values (
    arg_owner_id, arg_slug, trim(arg_name), let_description, arg_service_type,
    arg_input_schema, arg_output_schema, arg_endpoint_url,
    arg_price_credits, arg_version, arg_status,
    let_content_hash, now()
  )
  on conflict (owner_id, slug) do update set
    name = excluded.name,
    description = excluded.description,
    service_type = excluded.service_type,
    input_schema = excluded.input_schema,
    output_schema = excluded.output_schema,
    endpoint_url = excluded.endpoint_url,
    price_credits = excluded.price_credits,
    version = excluded.version,
    status = excluded.status,
    content_hash = excluded.content_hash,
    published_at = now(),
    updated_at = now()
  -- xmax = 0 distinguishes an insert from an update in an upsert.
  returning id, (xmax = 0) into let_service_id, let_created;

  -- Replace the assignments wholesale so republishing with a shorter list
  -- actually removes categories.
  delete from public.service_category_assignments
  where service_id = let_service_id;

  -- The foreign key rejects any slug that is not a real category.
  insert into public.service_category_assignments (service_id, category_slug)
  select let_service_id, unnest(let_sorted_slugs)
  on conflict do nothing;

  return query select let_service_id, let_created, false;
end;
$function$;

CREATE OR REPLACE FUNCTION public.revoke_developer_key (
  arg_key_id  text,
  arg_user_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
  let_owner_id text;
begin
  select owner_id into let_owner_id
  from public.developer_keys
  where id = arg_key_id;

  if let_owner_id is null then
    raise exception 'developer key % not found', arg_key_id
      using errcode = 'P0002';
  end if;

  if not public.is_member(let_owner_id, arg_user_id) then
    raise exception 'user % is not a member of owner %',
      arg_user_id, let_owner_id using errcode = '42501';
  end if;

  update public.developer_keys
  set revoked_at = now(),
      revoked_by_user_id = arg_user_id
  where id = arg_key_id and revoked_at is null;
end;
$function$;

ALTER TABLE "public"."developer_keys"
  ADD CONSTRAINT "developer_keys_created_by_user_id_fkey" FOREIGN KEY (created_by_user_id) REFERENCES auth.users(id);

ALTER TABLE "public"."developer_keys"
  ADD CONSTRAINT "developer_keys_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;

ALTER TABLE "public"."developer_keys"
  ADD CONSTRAINT "developer_keys_revoked_by_user_id_fkey" FOREIGN KEY (revoked_by_user_id) REFERENCES auth.users(id);

ALTER TABLE "public"."service_category_assignments"
  ADD CONSTRAINT "service_category_assignments_category_slug_fkey" FOREIGN KEY (category_slug) REFERENCES public.service_categories(slug);

ALTER TABLE "public"."services"
  ADD CONSTRAINT "services_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;

CREATE INDEX developer_keys_owner_idx ON public.developer_keys USING btree (owner_id)
  WHERE (revoked_at IS NULL);

CREATE INDEX service_category_assignments_slug_idx ON public.service_category_assignments USING btree (category_slug);

CREATE INDEX services_owner_idx ON public.services USING btree (owner_id);

CREATE INDEX services_type_idx ON public.services USING btree (service_type)
  WHERE (status = 'published'::text);

CREATE POLICY "developer_keys_select_member" ON "public"."developer_keys"
  FOR SELECT
  TO "authenticated"
  USING (public.is_member(owner_id));

CREATE POLICY "services_delete_member" ON "public"."services"
  FOR DELETE
  TO "authenticated"
  USING (public.is_member(owner_id));

CREATE POLICY "services_select_member" ON "public"."services"
  FOR SELECT
  TO "authenticated"
  USING (public.is_member(owner_id));

CREATE POLICY "services_update_member" ON "public"."services"
  FOR UPDATE
  TO "authenticated"
  USING (public.is_member(owner_id))
  WITH CHECK (public.is_member(owner_id));

COMMENT ON FUNCTION "public"."create_developer_key"(text, text, uuid) IS 'Creates a developer key and returns the secret once. Caps active keys at 10 per owner.';

COMMENT ON FUNCTION "public"."publish_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text) IS 'Idempotent upsert of a service and its categories, keyed on (owner_id, slug). No-ops when the content hash matches.';

COMMENT ON FUNCTION "public"."revoke_developer_key"(text, uuid) IS 'Revokes a developer key and records who did it. Idempotent, and never reversible.';

COMMENT ON TABLE "public"."developer_keys" IS 'Management credentials for the SDK and CLI. Hashed, capped at 10 active per owner.';

COMMENT ON TABLE "public"."service_category_assignments" IS 'Many-to-many between services and categories. Discovery and agent scope both read this.';

COMMENT ON TABLE "public"."services" IS 'Published capabilities. One endpoint, one price, one input and output schema.';

GRANT EXECUTE ON FUNCTION "public"."create_developer_key"(text, text, uuid) TO PUBLIC, "anon", "authenticated", "postgres", "service_role";

GRANT EXECUTE
  ON FUNCTION "public"."publish_service"(text, text, text, text, text, text[], jsonb, jsonb, text, integer, text, text)
  TO PUBLIC, "anon", "authenticated", "postgres", "service_role";

GRANT EXECUTE ON FUNCTION "public"."revoke_developer_key"(text, uuid) TO PUBLIC, "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."developer_keys" TO "anon";

REVOKE ALL ("created_at") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("created_at") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("created_by_user_id") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("created_by_user_id") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("display_prefix") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("display_prefix") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("last_used_at") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("last_used_at") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("name") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("name") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("owner_id") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("owner_id") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("revoked_at") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("revoked_at") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("revoked_by_user_id") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("revoked_by_user_id") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ("scopes") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("scopes") ON TABLE "public"."developer_keys" TO "authenticated";

REVOKE ALL ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."developer_keys" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."developer_keys" TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE
  ON TABLE "public"."service_category_assignments"
  TO "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."services" TO "anon", "authenticated", "postgres", "service_role";

REVOKE ALL ("id") ON TABLE "public"."developer_keys" FROM "authenticated";

GRANT SELECT ("id") ON TABLE "public"."developer_keys" TO "authenticated";

ALTER TABLE "public"."service_category_assignments"
  ADD CONSTRAINT "service_category_assignments_service_id_fkey" FOREIGN KEY (service_id) REFERENCES public.services(id) ON DELETE CASCADE;

CREATE INDEX services_published_idx ON public.services USING btree (id)
  WHERE (status = 'published'::text);

CREATE POLICY "service_category_assignments_delete_member" ON "public"."service_category_assignments"
  FOR DELETE
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.services s
  WHERE ((s.id = service_category_assignments.service_id) AND public.is_member(s.owner_id)))));

CREATE POLICY "service_category_assignments_insert_member" ON "public"."service_category_assignments"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.services s
  WHERE ((s.id = service_category_assignments.service_id) AND public.is_member(s.owner_id)))));

CREATE POLICY "service_category_assignments_select_member" ON "public"."service_category_assignments"
  FOR SELECT
  TO "authenticated"
  USING ((EXISTS ( SELECT 1
   FROM public.services s
  WHERE ((s.id = service_category_assignments.service_id) AND public.is_member(s.owner_id)))));
