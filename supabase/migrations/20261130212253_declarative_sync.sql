SET local check_function_bodies = off;

ALTER TABLE "public"."owners"
  ADD COLUMN "slug" text;

CREATE OR REPLACE FUNCTION private.is_owner_slug_free (
  arg_slug text
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
  select not private.is_reserved_owner_slug(arg_slug)
    and not exists (select 1 from public.owners as o where o.slug = arg_slug);
$function$;

CREATE OR REPLACE FUNCTION private.is_reserved_owner_slug (
  arg_slug text
)
  RETURNS boolean
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select arg_slug = any (array[
    -- brand
    'usevaris', 'varis', 'varis-hq', 'varishq', 'ojehs', 'official', 'verified',
    'staff', 'team', 'support', 'security', 'trust', 'abuse', 'legal',
    'billing', 'payments', 'payouts', 'press', 'status',
    -- product
    'skills', 'skill', 'services', 'service', 'agents', 'agent', 'mcp',
    'marketplace', 'market', 'store', 'registry', 'gateway', 'invoke',
    'invocations', 'credits', 'earnings', 'sdk', 'cli', 'api',
    -- paths and web app words
    'a', 'about', 'account', 'accounts', 'admin', 'administrator', 'app',
    'apps', 'assets', 'auth', 'authorisation', 'authorization', 'blog',
    'callback', 'careers', 'changelog', 'contact', 'dashboard', 'developer',
    'developers', 'docs', 'download', 'downloads', 'explore', 'fund', 'help',
    'home', 'jobs', 'login', 'logout', 'me', 'new', 'null', 'oauth', 'owner',
    'owners', 'pricing', 'privacy', 'research', 'root', 'search', 'settings',
    'sign-in', 'sign-out', 'sign-up', 'signin', 'signout', 'signup',
    'static', 'system', 'terms', 'transactions', 'undefined', 'user', 'users',
    'v1', 'v2', 'webhooks', 'workspace', 'workspaces', 'www'
  ]);
$function$;

CREATE OR REPLACE FUNCTION private.owners_guard_slug()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'private', 'pg_temp'
  AS $function$
begin
  if new.slug is not distinct from old.slug then
    return new;
  end if;

  if new.slug is not null
    and private.is_reserved_owner_slug(new.slug)
    and new.id not in (select private.platform_admin_owner_ids())
  then
    raise exception 'owner_slug_reserved'
      using errcode = '23514',
            detail = format('%s is reserved by Varis.', new.slug);
  end if;

  if old.slug is not null and exists (
    select 1
    from public.services as s
    where s.owner_id = new.id
      and s.status <> 'draft'
  ) then
    raise exception 'owner_slug_locked'
      using errcode = '23514',
            detail = 'The slug locks once the owner publishes a skill or a service.';
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.slugify (
  arg_text text
)
  RETURNS text
  LANGUAGE sql
  IMMUTABLE
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select nullif(
    rtrim(
      left(
        btrim(regexp_replace(lower(coalesce(arg_text, '')), '[^a-z0-9]+', '-', 'g'), '-'),
        39
      ),
      '-'
    ),
    ''
  );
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
    -- Revive the last agent this user connected from this client. Two
    -- approvals racing to revive the same row: the second waits on the lock,
    -- then finds the row no longer revoked, so it falls through to the
    -- insert, which yields to the active agent below. If a concurrent
    -- approval created an active agent for this client in the meantime,
    -- reviving would break agents_owner_client_idx; that agent wins instead.
    begin
      update public.agents as a
      set revoked_at = null
      where a.id = (
        select r.id
        from public.agents as r
        where r.owner_id = arg_owner_id
          and r.client_id = arg_client_id
          and r.created_by_user_id = arg_user_id
          and r.revoked_at is not null
        order by r.revoked_at desc
        limit 1
        for update
      )
        and a.revoked_at is not null
      returning a.id into let_agent_id;
    exception when unique_violation then
      let_agent_id := null;
    end;
  end if;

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

CREATE OR REPLACE FUNCTION public.suggest_owner_slug (
  arg_user_id uuid
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'auth', 'private', 'pg_temp'
  AS $function$
declare
  let_user public.users;
  let_base text;
  let_candidate text;
  let_attempt integer;
begin
  select * into let_user from public.users where id = arg_user_id;

  if let_user.id is null then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;

  -- A GitHub username fits the slug format as is, so slugify only lowercases
  -- it. The earliest identity, should a user ever link two.
  select private.slugify(i.identity_data ->> 'user_name') into let_base
  from auth.identities as i
  where i.user_id = arg_user_id
    and i.provider = 'github'
  order by i.created_at
  limit 1;

  if let_base is null then
    let_base := private.slugify(concat_ws(' ', let_user.first_name, let_user.last_name));
  end if;

  if let_base is null then
    let_base := private.slugify(split_part(let_user.email, '@', 1));
  end if;

  if let_base is null then
    return null;
  end if;

  if private.is_owner_slug_free(let_base) then
    return let_base;
  end if;

  -- Room for the suffix: 34 characters, a hyphen, and four digits is 39.
  let_base := rtrim(left(let_base, 34), '-');

  for let_attempt in 1..20 loop
    let_candidate := let_base || '-' || (1000 + floor(random() * 9000))::integer;
    if private.is_owner_slug_free(let_candidate) then
      return let_candidate;
    end if;
  end loop;

  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.user_id_for_github_account (
  arg_github_user_id text
)
  RETURNS uuid
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'auth', 'pg_temp'
  AS $function$
  select i.user_id
  from auth.identities as i
  where i.provider = 'github'
    and i.provider_id = arg_github_user_id;
$function$;

ALTER TABLE "public"."owners"
  ADD CONSTRAINT "owners_slug_format" CHECK (((slug ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'::text) AND (char_length(slug) <= 39)));

ALTER TABLE "public"."owners"
  ADD CONSTRAINT "owners_slug_unique" UNIQUE (slug);

CREATE TRIGGER owners_guard_slug_trigger
  BEFORE UPDATE OF slug ON public.owners
  FOR EACH ROW
  EXECUTE FUNCTION private.owners_guard_slug();

COMMENT ON COLUMN "public"."owners"."slug" IS 'Public handle in owner/name. Globally unique; locked once the owner publishes a skill or a service.';

COMMENT ON FUNCTION "private"."is_reserved_owner_slug"(text) IS 'True for slugs only an owner with a platform admin member may take: Varis''s brand, products, and paths.';

COMMENT ON FUNCTION "private"."slugify"(text) IS 'Lowercase a-z, 0-9, and single hyphens, trimmed, at most 39 characters. Null when empty.';

COMMENT ON FUNCTION "public"."suggest_owner_slug"(uuid) IS 'A slug to prefill: the GitHub username, else first-last, else the email local part, suffixed when taken or reserved. Writes nothing.';

COMMENT ON FUNCTION "public"."user_id_for_github_account"(text) IS 'The user whose GitHub identity has this numeric GitHub user ID, or null.';

GRANT EXECUTE ON FUNCTION "private"."is_owner_slug_free"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "private"."is_reserved_owner_slug"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "private"."owners_guard_slug"() TO "postgres";

GRANT EXECUTE ON FUNCTION "private"."slugify"(text) TO "postgres";

REVOKE ALL ON FUNCTION "public"."suggest_owner_slug"(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."suggest_owner_slug"(uuid) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."user_id_for_github_account"(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."user_id_for_github_account"(text) TO "postgres", "service_role";

REVOKE ALL ("slug") ON TABLE "public"."owners" FROM "authenticated";

GRANT UPDATE ("slug") ON TABLE "public"."owners" TO "authenticated";
