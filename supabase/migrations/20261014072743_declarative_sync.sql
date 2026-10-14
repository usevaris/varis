SET local check_function_bodies = off;

DROP INDEX "public"."agents_owner_client_idx";

CREATE TABLE "public"."oauth_grants" (
  "agent_id"              text                     NOT NULL,
  "client_id"             text                     NOT NULL,
  "redirect_uri"          text                     NOT NULL,
  "code_challenge"        text                     NOT NULL,
  "resource"              text                     NOT NULL,
  "code_hash"             text                     NOT NULL,
  "code_expires_at"       timestamp with time zone NOT NULL DEFAULT (now() + '00:05:00'::interval),
  "code_used_at"          timestamp with time zone,
  "refresh_hash"          text,
  "previous_refresh_hash" text,
  "refresh_expires_at"    timestamp with time zone,
  "revoked_at"            timestamp with time zone,
  "created_at"            timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "oauth_grants_code_challenge_format" CHECK ((code_challenge ~ '^[A-Za-z0-9_-]{43}$'::text)),
  CONSTRAINT "oauth_grants_code_hash_format" CHECK ((code_hash ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "oauth_grants_code_hash_key" UNIQUE (code_hash),
  CONSTRAINT "oauth_grants_previous_refresh_hash_format" CHECK ((previous_refresh_hash ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "oauth_grants_previous_refresh_hash_key" UNIQUE (previous_refresh_hash),
  CONSTRAINT "oauth_grants_refresh_hash_format" CHECK ((refresh_hash ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "oauth_grants_refresh_hash_key" UNIQUE (refresh_hash),
  CONSTRAINT "oauth_grants_refresh_shape" CHECK ((((refresh_hash IS NULL) = (refresh_expires_at IS NULL)) AND ((refresh_hash IS NULL) OR (code_used_at IS NOT NULL)))),
  "id"                    text                     NOT NULL DEFAULT private.generate_id('ogrt'::text),
  CONSTRAINT "oauth_grants_id_format" CHECK ((id ~ '^var_ogrt_[0-9A-Za-z]{14}$'::text)),
  CONSTRAINT "oauth_grants_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."oauth_grants"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."agent_credentials"
  ADD COLUMN "grant_id" text;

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
  if arg_kind !~ '^[a-z]{2,3}$' then
    raise exception 'kind must be 2 or 3 lowercase letters, got %', arg_kind;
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

CREATE OR REPLACE FUNCTION private.issue_oauth_tokens (
  arg_grant_id text
)
  RETURNS TABLE (
    access_token      text,
    refresh_token     text,
    access_expires_at timestamp with time zone
  )
  LANGUAGE plpgsql
  SET search_path TO 'public', 'private'
  AS $function$
declare
  let_access text;
  let_refresh text;
  let_expires_at timestamptz := now() + interval '1 hour';
begin
  let_access := private.generate_secret('oat', 40);
  let_refresh := private.generate_secret('ort', 40);

  update public.oauth_grants as g
  set previous_refresh_hash = g.refresh_hash,
      refresh_hash = private.hash_secret(let_refresh),
      refresh_expires_at = now() + interval '180 days'
  where g.id = arg_grant_id;

  insert into public.agent_credentials (
    agent_id, credential_type, secret_hash, display_prefix, expires_at, grant_id
  )
  select
    g.agent_id,
    'oauth',
    private.hash_secret(let_access),
    -- var_oat_ and six characters, as agent keys show var_ak_ and six.
    substr(let_access, 1, 14),
    let_expires_at,
    g.id
  from public.oauth_grants as g
  where g.id = arg_grant_id;

  return query select let_access, let_refresh, let_expires_at;
end;
$function$;

CREATE OR REPLACE FUNCTION private.revoke_oauth_grant (
  arg_grant_id text
)
  RETURNS void
  LANGUAGE sql
  SET search_path TO 'public'
  AS $function$
  update public.oauth_grants
  set revoked_at = now()
  where id = arg_grant_id
    and revoked_at is null;

  update public.agent_credentials
  set revoked_at = now()
  where grant_id = arg_grant_id
    and revoked_at is null;
$function$;

CREATE OR REPLACE FUNCTION public.approve_oauth_grant (
  arg_user_id               uuid,
  arg_owner_id              text,
  arg_client_id             text,
  arg_client_name           text,
  arg_redirect_uri          text,
  arg_code_challenge        text,
  arg_resource              text,
  arg_daily_credit_limit    integer,
  arg_per_call_credit_limit integer
)
  RETURNS TABLE (
    code     text,
    agent_id text,
    grant_id text
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private'
  AS $function$
declare
  let_agent_id text;
  let_grant_id text;
  let_code text;
  let_name text;
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'user % is not a member of owner %',
      arg_user_id, arg_owner_id
      using errcode = '42501';
  end if;

  let_name := left(trim(coalesce(arg_client_name, '')), 128);
  if let_name = '' then
    raise exception 'client name cannot be empty' using errcode = '22023';
  end if;

  select a.id into let_agent_id
  from public.agents as a
  where a.owner_id = arg_owner_id
    and a.client_id = arg_client_id
    and a.revoked_at is null
  for update;

  if let_agent_id is null then
    -- Two approvals racing for a new client: the loser's insert does nothing,
    -- and it picks up the winner's agent below.
    insert into public.agents as a (
      owner_id, name, created_by_user_id, client_id, client_name,
      daily_credit_limit, per_call_credit_limit, category_scope
    )
    values (
      arg_owner_id, let_name, arg_user_id, arg_client_id, let_name,
      arg_daily_credit_limit, arg_per_call_credit_limit, 'all'
    )
    on conflict (owner_id, client_id)
      where client_id is not null and revoked_at is null
      do nothing
    returning a.id into let_agent_id;
  end if;

  if let_agent_id is null then
    select a.id into let_agent_id
    from public.agents as a
    where a.owner_id = arg_owner_id
      and a.client_id = arg_client_id
      and a.revoked_at is null
    for update;
  end if;

  update public.agents as a
  set daily_credit_limit = arg_daily_credit_limit,
      per_call_credit_limit = arg_per_call_credit_limit,
      client_name = let_name
  where a.id = let_agent_id;

  -- A reconnect replaces every older connection from this client.
  perform private.revoke_oauth_grant(g.id)
  from public.oauth_grants as g
  where g.agent_id = let_agent_id
    and g.revoked_at is null;

  let_code := private.generate_secret('oac', 40);

  insert into public.oauth_grants as g (
    agent_id, client_id, redirect_uri, code_challenge, resource, code_hash
  )
  values (
    let_agent_id, arg_client_id, arg_redirect_uri, arg_code_challenge,
    arg_resource, private.hash_secret(let_code)
  )
  returning g.id into let_grant_id;

  return query select let_code, let_agent_id, let_grant_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.exchange_oauth_code (
  arg_code_hash      text,
  arg_client_id      text,
  arg_redirect_uri   text,
  arg_code_challenge text,
  arg_resource       text
)
  RETURNS TABLE (
    outcome           text,
    access_token      text,
    refresh_token     text,
    access_expires_at timestamp with time zone
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private'
  AS $function$
declare
  let_grant public.oauth_grants;
  let_agent_revoked_at timestamptz;
begin
  select * into let_grant
  from public.oauth_grants as g
  where g.code_hash = arg_code_hash
  for update;

  if let_grant.id is null then
    return query select 'invalid_grant', null::text, null::text, null::timestamptz;
    return;
  end if;

  if let_grant.code_used_at is not null then
    perform private.revoke_oauth_grant(let_grant.id);
    return query select 'invalid_grant', null::text, null::text, null::timestamptz;
    return;
  end if;

  if let_grant.revoked_at is not null
    or now() >= let_grant.code_expires_at
    or let_grant.client_id <> arg_client_id
    or let_grant.redirect_uri <> arg_redirect_uri
    or let_grant.code_challenge <> arg_code_challenge
  then
    return query select 'invalid_grant', null::text, null::text, null::timestamptz;
    return;
  end if;

  if arg_resource is not null and arg_resource <> let_grant.resource then
    return query select 'invalid_target', null::text, null::text, null::timestamptz;
    return;
  end if;

  select a.revoked_at into let_agent_revoked_at
  from public.agents as a
  where a.id = let_grant.agent_id;

  if let_agent_revoked_at is not null then
    return query select 'invalid_grant', null::text, null::text, null::timestamptz;
    return;
  end if;

  update public.oauth_grants as g
  set code_used_at = now()
  where g.id = let_grant.id;

  return query
  select 'issued', t.access_token, t.refresh_token, t.access_expires_at
  from private.issue_oauth_tokens(let_grant.id) as t;
end;
$function$;

CREATE OR REPLACE FUNCTION public.rotate_oauth_refresh_token (
  arg_refresh_hash text,
  arg_client_id    text,
  arg_resource     text
)
  RETURNS TABLE (
    outcome           text,
    access_token      text,
    refresh_token     text,
    access_expires_at timestamp with time zone
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private'
  AS $function$
declare
  let_grant public.oauth_grants;
  let_agent_revoked_at timestamptz;
begin
  select * into let_grant
  from public.oauth_grants as g
  where g.refresh_hash = arg_refresh_hash
  for update;

  if let_grant.id is null then
    -- A replaced token, used again: revoke, whoever is asking.
    select * into let_grant
    from public.oauth_grants as g
    where g.previous_refresh_hash = arg_refresh_hash
    for update;

    if let_grant.id is not null then
      perform private.revoke_oauth_grant(let_grant.id);
    end if;

    return query select 'invalid_grant', null::text, null::text, null::timestamptz;
    return;
  end if;

  if let_grant.revoked_at is not null
    or now() >= let_grant.refresh_expires_at
    or let_grant.client_id <> arg_client_id
  then
    return query select 'invalid_grant', null::text, null::text, null::timestamptz;
    return;
  end if;

  if arg_resource is not null and arg_resource <> let_grant.resource then
    return query select 'invalid_target', null::text, null::text, null::timestamptz;
    return;
  end if;

  select a.revoked_at into let_agent_revoked_at
  from public.agents as a
  where a.id = let_grant.agent_id;

  if let_agent_revoked_at is not null then
    return query select 'invalid_grant', null::text, null::text, null::timestamptz;
    return;
  end if;

  return query
  select 'issued', t.access_token, t.refresh_token, t.access_expires_at
  from private.issue_oauth_tokens(let_grant.id) as t;
end;
$function$;

ALTER TABLE "public"."agent_credentials"
  ADD CONSTRAINT "agent_credentials_grant_shape" CHECK (((credential_type = 'oauth'::text) = (grant_id IS NOT NULL)));

ALTER TABLE "public"."oauth_grants"
  ADD CONSTRAINT "oauth_grants_agent_id_fkey" FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE CASCADE;

CREATE INDEX agent_credentials_grant_id_idx ON public.agent_credentials USING btree (grant_id)
  WHERE (grant_id IS NOT NULL);

CREATE UNIQUE INDEX agents_owner_client_idx ON public.agents USING btree (owner_id, client_id)
  WHERE ((client_id IS NOT NULL) AND (revoked_at IS NULL));

CREATE INDEX oauth_grants_agent_id_idx ON public.oauth_grants USING btree (agent_id);

COMMENT ON FUNCTION "private"."issue_oauth_tokens"(text) IS 'Issues a 1-hour access token and a rotated 180-day refresh token for an OAuth grant.';

COMMENT ON FUNCTION "private"."revoke_oauth_grant"(text) IS 'Revokes an OAuth grant and its access tokens.';

COMMENT ON FUNCTION "public"."approve_oauth_grant"(uuid, text, text, text, text, text, text, integer, integer) IS 'Approves an OAuth client for an owner: creates or reuses its agent, saves the limits, revokes older grants, returns a one-time code.';

COMMENT ON FUNCTION "public"."exchange_oauth_code"(text, text, text, text, text) IS 'Exchanges an OAuth authorisation code, once, for an access token and a refresh token. A reused code revokes the grant.';

COMMENT ON FUNCTION "public"."rotate_oauth_refresh_token"(text, text, text) IS 'Rotates an OAuth refresh token: a new access token and refresh token. A replaced token used again revokes the grant.';

COMMENT ON TABLE "public"."oauth_grants" IS 'One OAuth approval: its authorisation code, its live refresh token, and the one that token replaced.';

REVOKE ALL ON FUNCTION "private"."issue_oauth_tokens"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."issue_oauth_tokens"(text) TO "postgres";

REVOKE ALL ON FUNCTION "private"."revoke_oauth_grant"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."revoke_oauth_grant"(text) TO "postgres";

REVOKE ALL ON FUNCTION "public"."approve_oauth_grant"(uuid, text, text, text, text, text, text, integer, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."approve_oauth_grant"(uuid, text, text, text, text, text, text, integer, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."exchange_oauth_code"(text, text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."exchange_oauth_code"(text, text, text, text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."rotate_oauth_refresh_token"(text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."rotate_oauth_refresh_token"(text, text, text) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."oauth_grants" TO "anon", "authenticated", "postgres", "service_role";

ALTER TABLE "public"."agent_credentials"
  ADD CONSTRAINT "agent_credentials_grant_id_fkey" FOREIGN KEY (grant_id) REFERENCES public.oauth_grants(id) ON DELETE CASCADE;
