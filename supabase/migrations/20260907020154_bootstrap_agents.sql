SET local check_function_bodies = off;

CREATE TABLE "public"."agent_categories" (
  "agent_id"      text NOT NULL,
  "category_slug" text NOT NULL,
  CONSTRAINT "agent_categories_pkey" PRIMARY KEY (agent_id, category_slug)
);

ALTER TABLE "public"."agent_categories"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."agent_credentials" (
  "agent_id"        text                     NOT NULL,
  "credential_type" text                     NOT NULL,
  "secret_hash"     text                     NOT NULL,
  "display_prefix"  text                     NOT NULL,
  "client_id"       text,
  "client_name"     text,
  "expires_at"      timestamp with time zone,
  "revoked_at"      timestamp with time zone,
  "last_used_at"    timestamp with time zone,
  "created_at"      timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "agent_credentials_hash_format" CHECK ((secret_hash ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "agent_credentials_key_has_no_oauth_fields" CHECK (((credential_type <> 'key'::text) OR ((client_id IS NULL) AND (expires_at IS NULL)))),
  CONSTRAINT "agent_credentials_secret_hash_key" UNIQUE (secret_hash),
  CONSTRAINT "agent_credentials_type_valid" CHECK ((credential_type = ANY (ARRAY['key'::text, 'oauth'::text]))),
  "id"              text                     NOT NULL DEFAULT private.generate_id('cred'::text),
  CONSTRAINT "agent_credentials_id_format" CHECK ((id ~ '^var_cred_[0-9A-Za-z]{14}$'::text)),
  CONSTRAINT "agent_credentials_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."agent_credentials"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."agents" (
  "owner_id"              text                     NOT NULL,
  "name"                  text                     NOT NULL,
  "created_by_user_id"    uuid,
  "daily_credit_limit"    integer,
  "per_call_credit_limit" integer,
  "category_scope"        text                     NOT NULL DEFAULT 'all'::text,
  "revoked_at"            timestamp with time zone,
  "created_at"            timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "agents_category_scope_valid" CHECK ((category_scope = ANY (ARRAY['all'::text, 'listed'::text]))),
  CONSTRAINT "agents_daily_limit_positive" CHECK ((daily_credit_limit > 0)),
  CONSTRAINT "agents_name_not_blank" CHECK ((length(TRIM(BOTH FROM name)) > 0)),
  CONSTRAINT "agents_per_call_limit_positive" CHECK ((per_call_credit_limit > 0)),
  "id"                    text                     NOT NULL DEFAULT private.generate_id('agnt'::text),
  CONSTRAINT "agents_id_format" CHECK ((id ~ '^var_agnt_[0-9A-Za-z]{14}$'::text)),
  CONSTRAINT "agents_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."agents"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.generate_secret (
  arg_kind   text,
  arg_length integer DEFAULT 64
)
  RETURNS text
  LANGUAGE plpgsql
  SET search_path TO 'extensions', 'public'
  AS $function$
declare
  let_alphabet constant text :=
    '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  let_result text := '';
  let_bytes bytea;
  let_byte integer;
  let_i integer;
begin
  if arg_kind !~ '^[a-z]{2}$' then
    raise exception 'kind must be exactly 2 lowercase letters, got %', arg_kind;
  end if;

  if arg_length < 24 then
    raise exception 'secret length must be at least 24, got %', arg_length;
  end if;

  while length(let_result) < arg_length loop
    let_bytes := extensions.gen_random_bytes(48);
    for let_i in 0..47 loop
      exit when length(let_result) >= arg_length;
      let_byte := get_byte(let_bytes, let_i);
      -- 248 is 4 * 62. Discarding 248 through 255 removes modulo bias.
      if let_byte < 248 then
        let_result := let_result || substr(let_alphabet, 1 + (let_byte % 62), 1);
      end if;
    end loop;
  end loop;

  return 'var_' || arg_kind || '_' || let_result;
end;
$function$;

CREATE OR REPLACE FUNCTION private.hash_secret (
  arg_secret text
)
  RETURNS text
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'extensions'
  AS $function$
  select encode(extensions.digest(arg_secret, 'sha256'), 'hex');
$function$;

CREATE OR REPLACE FUNCTION public.create_agent (
  arg_owner_id              text,
  arg_name                  text,
  arg_created_by_user_id    uuid    DEFAULT NULL::uuid,
  arg_daily_credit_limit    integer DEFAULT NULL::integer,
  arg_per_call_credit_limit integer DEFAULT NULL::integer,
  arg_category_slugs        text[]  DEFAULT NULL::text[]
)
  RETURNS TABLE (
    agent_id       text,
    credential_id  text,
    secret         text,
    display_prefix text
  )
  LANGUAGE plpgsql
  SET search_path TO 'public', 'private'
  AS $function$
declare
  let_agent_id text;
  let_credential_id text;
  let_secret text;
  let_display_prefix text;
  let_scope text;
begin
  -- A null or empty category list means unrestricted. An explicit list
  -- restricts, and the scope column is what makes an empty agent_categories
  -- table unambiguous later.
  if arg_category_slugs is null or cardinality(arg_category_slugs) = 0 then
    let_scope := 'all';
  else
    let_scope := 'listed';
  end if;

  insert into public.agents (
    owner_id, name, created_by_user_id,
    daily_credit_limit, per_call_credit_limit, category_scope
  )
  values (
    arg_owner_id, trim(arg_name), arg_created_by_user_id,
    arg_daily_credit_limit, arg_per_call_credit_limit, let_scope
  )
  returning id into let_agent_id;

  if let_scope = 'listed' then
    -- The foreign key rejects any slug that is not a real category, which is
    -- what stops a caller inventing scopes.
    insert into public.agent_categories (agent_id, category_slug)
    select let_agent_id, unnest(arg_category_slugs)
    on conflict do nothing;
  end if;

  let_secret := private.generate_secret('ak');
  let_display_prefix := substr(let_secret, 1, 13);

  insert into public.agent_credentials (
    agent_id, credential_type, secret_hash, display_prefix
  )
  values (
    let_agent_id, 'key', private.hash_secret(let_secret), let_display_prefix
  )
  returning id into let_credential_id;

  return query select
    let_agent_id,
    let_credential_id,
    let_secret,
    let_display_prefix;
end;
$function$;

CREATE OR REPLACE FUNCTION public.is_agent_member (
  arg_agent_id text
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'auth'
  AS $function$
  select exists (
    select 1
    from public.agents a
    join public.members m on m.owner_id = a.owner_id
    where a.id = arg_agent_id
      and m.user_id = (select auth.uid())
  );
$function$;

ALTER TABLE "public"."agent_categories"
  ADD CONSTRAINT "agent_categories_category_slug_fkey" FOREIGN KEY (category_slug) REFERENCES public.service_categories(slug) ON DELETE RESTRICT;

ALTER TABLE "public"."agents"
  ADD CONSTRAINT "agents_created_by_user_id_fkey" FOREIGN KEY (created_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE "public"."agents"
  ADD CONSTRAINT "agents_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;

CREATE INDEX agent_credentials_agent_id_idx ON public.agent_credentials USING btree (agent_id);

CREATE INDEX agents_owner_id_idx ON public.agents USING btree (owner_id);

CREATE POLICY "agent_categories_delete" ON "public"."agent_categories"
  FOR DELETE
  TO "authenticated"
  USING (public.is_agent_member(agent_id));

CREATE POLICY "agent_categories_insert" ON "public"."agent_categories"
  FOR INSERT
  TO "authenticated"
  WITH CHECK (public.is_agent_member(agent_id));

CREATE POLICY "agent_categories_select" ON "public"."agent_categories"
  FOR SELECT
  TO "authenticated"
  USING (public.is_agent_member(agent_id));

CREATE POLICY "agent_credentials_select" ON "public"."agent_credentials"
  FOR SELECT
  TO "authenticated"
  USING (public.is_agent_member(agent_id));

CREATE POLICY "agent_credentials_update" ON "public"."agent_credentials"
  FOR UPDATE
  TO "authenticated"
  USING (public.is_agent_member(agent_id))
  WITH CHECK (public.is_agent_member(agent_id));

CREATE POLICY "agents_select" ON "public"."agents"
  FOR SELECT
  TO "authenticated"
  USING (public.is_member(owner_id));

CREATE POLICY "agents_update" ON "public"."agents"
  FOR UPDATE
  TO "authenticated"
  USING (public.is_member(owner_id))
  WITH CHECK (public.is_member(owner_id));

COMMENT ON COLUMN "public"."agent_credentials"."display_prefix" IS 'First characters of the secret, in clear, so the dashboard can list credentials.';

COMMENT ON COLUMN "public"."agents"."category_scope" IS 'all: any category. listed: only rows in agent_categories. Prevents an empty scope from failing open.';

COMMENT ON FUNCTION "private"."generate_secret"(text, integer) IS 'Generates a bearer token, for example var_ak_9fK2mQ... Never stored in clear.';

COMMENT ON FUNCTION "private"."hash_secret"(text) IS 'SHA-256 hex of a bearer token. Used at mint time and on every gateway request.';

COMMENT ON FUNCTION "public"."create_agent"(text, text, uuid, integer, integer, text[]) IS 'Creates an agent, its category scope, and its first key in one transaction. Returns the secret once.';

COMMENT ON FUNCTION "public"."is_agent_member"(text) IS 'Does the calling user belong to the owner of this agent? Called by agent RLS policies.';

COMMENT ON TABLE "public"."agent_categories" IS 'Category scope for agents with category_scope = listed. Ignored when scope is all.';

COMMENT ON TABLE "public"."agent_credentials" IS 'Bearer tokens resolving to an agent. Both API keys and OAuth tokens live here.';

COMMENT ON TABLE "public"."agents" IS 'The spending profile a credential resolves to. Owner, limits, revocation.';

REVOKE ALL ON FUNCTION "private"."generate_secret"(text, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."generate_secret"(text, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "private"."hash_secret"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."hash_secret"(text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."create_agent"(text, text, uuid, integer, integer, text[]) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."create_agent"(text, text, uuid, integer, integer, text[]) TO "postgres", "service_role";

GRANT EXECUTE ON FUNCTION "public"."is_agent_member"(text) TO PUBLIC, "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."agent_categories" TO "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."agent_credentials" TO "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."agents" TO "anon", "authenticated", "postgres", "service_role";

ALTER TABLE "public"."agent_categories"
  ADD CONSTRAINT "agent_categories_agent_id_fkey" FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;

ALTER TABLE "public"."agent_credentials"
  ADD CONSTRAINT "agent_credentials_agent_id_fkey" FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;
