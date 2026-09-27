SET local check_function_bodies = off;

CREATE TABLE "public"."device_authorisations" (
  "device_code_hash"         text                     NOT NULL,
  "user_code"                text                     NOT NULL,
  "status"                   text                     NOT NULL DEFAULT 'pending'::text,
  "user_id"                  uuid,
  "device_name"              text                     NOT NULL,
  "polling_interval_seconds" integer                  NOT NULL DEFAULT 5,
  "last_polled_at"           timestamp with time zone,
  "expires_at"               timestamp with time zone NOT NULL DEFAULT (now() + '00:10:00'::interval),
  "decided_at"               timestamp with time zone,
  "consumed_at"              timestamp with time zone,
  "created_at"               timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "device_authorisations_device_code_hash_key" UNIQUE (device_code_hash),
  CONSTRAINT "device_authorisations_device_name_length" CHECK (((char_length(device_name) >= 1) AND (char_length(device_name) <= 128))),
  CONSTRAINT "device_authorisations_hash_format" CHECK ((device_code_hash ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "device_authorisations_interval_positive" CHECK ((polling_interval_seconds > 0)),
  CONSTRAINT "device_authorisations_status_shape" CHECK (
CASE status
    WHEN 'pending'::text THEN ((user_id IS NULL) AND (decided_at IS NULL) AND (consumed_at IS NULL))
    WHEN 'approved'::text THEN ((user_id IS NOT NULL) AND (decided_at IS NOT NULL) AND (consumed_at IS NULL))
    WHEN 'denied'::text THEN ((user_id IS NOT NULL) AND (decided_at IS NOT NULL) AND (consumed_at IS NULL))
    WHEN 'consumed'::text THEN ((user_id IS NOT NULL) AND (decided_at IS NOT NULL) AND (consumed_at IS NOT NULL))
    ELSE NULL::boolean
END),
  CONSTRAINT "device_authorisations_status_valid" CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'denied'::text, 'consumed'::text]))),
  CONSTRAINT "device_authorisations_user_code_format" CHECK ((user_code ~ '^[BCDFGHJKLMNPQRSTVWXZ]{8}$'::text)),
  "id"                       text                     NOT NULL DEFAULT private.generate_id('dvau'::text),
  CONSTRAINT "device_authorisations_id_format" CHECK ((id ~ '^var_dvau_[0-9A-Za-z]{14}$'::text)),
  CONSTRAINT "device_authorisations_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."device_authorisations"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."device_tokens" (
  "user_id"                 uuid                     NOT NULL,
  "device_authorisation_id" text,
  "token_hash"              text                     NOT NULL,
  "display_prefix"          text                     NOT NULL,
  "device_name"             text                     NOT NULL,
  "created_at"              timestamp with time zone NOT NULL DEFAULT now(),
  "last_used_at"            timestamp with time zone,
  "expires_at"              timestamp with time zone NOT NULL DEFAULT (now() + '180 days'::interval),
  "revoked_at"              timestamp with time zone,
  CONSTRAINT "device_tokens_device_authorisation_id_key" UNIQUE (device_authorisation_id),
  CONSTRAINT "device_tokens_device_name_length" CHECK (((char_length(device_name) >= 1) AND (char_length(device_name) <= 128))),
  CONSTRAINT "device_tokens_display_prefix_format" CHECK ((display_prefix ~ '^var_dt_'::text)),
  CONSTRAINT "device_tokens_hash_format" CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "device_tokens_token_hash_key" UNIQUE (token_hash),
  "id"                      text                     NOT NULL DEFAULT private.generate_id('dvtk'::text),
  CONSTRAINT "device_tokens_id_format" CHECK ((id ~ '^var_dvtk_[0-9A-Za-z]{14}$'::text)),
  CONSTRAINT "device_tokens_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."device_tokens"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.device_authorisations_guard_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
begin
  if new.id is distinct from old.id
    or new.device_code_hash is distinct from old.device_code_hash
    or new.user_code is distinct from old.user_code
    or new.device_name is distinct from old.device_name
    or new.expires_at is distinct from old.expires_at
    or new.created_at is distinct from old.created_at
  then
    raise exception 'device_authorisation_immutable'
      using errcode = '23514',
            detail = 'Only status, its decision columns, and polling bookkeeping may change.';
  end if;

  -- Write-once once set. The status shape constraint keeps them null until
  -- their status arrives.
  if old.user_id is not null and new.user_id is distinct from old.user_id then
    raise exception 'user_id_is_write_once' using errcode = '23514';
  end if;

  if old.decided_at is not null and new.decided_at is distinct from old.decided_at then
    raise exception 'decided_at_is_write_once' using errcode = '23514';
  end if;

  if new.status is distinct from old.status then
    if not (
      (old.status = 'pending' and new.status in ('approved', 'denied'))
      or (old.status = 'approved' and new.status = 'consumed')
    ) then
      raise exception 'invalid_status_transition'
        using errcode = '23514',
              detail = format('%s -> %s is not allowed', old.status, new.status);
    end if;

    if now() >= old.expires_at then
      raise exception 'device_authorisation_expired'
        using errcode = '23514',
              detail = format('%s -> %s after expires_at', old.status, new.status);
    end if;
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.device_tokens_guard_update()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'public', 'pg_temp'
  AS $function$
begin
  if new.id is distinct from old.id
    or new.user_id is distinct from old.user_id
    or new.token_hash is distinct from old.token_hash
    or new.display_prefix is distinct from old.display_prefix
    or new.device_name is distinct from old.device_name
    or new.created_at is distinct from old.created_at
  then
    raise exception 'device_token_immutable'
      using errcode = '23514',
            detail = 'Only last_used_at, expires_at, and revoked_at may change.';
  end if;

  -- The foreign key's on delete set null is the one allowed change.
  if new.device_authorisation_id is distinct from old.device_authorisation_id
    and new.device_authorisation_id is not null
  then
    raise exception 'device_authorisation_id_is_immutable' using errcode = '23514';
  end if;

  -- Revocation is final. Un-revoking would resurrect a token its owner
  -- believes is dead.
  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception 'revoked_at_is_write_once' using errcode = '23514';
  end if;

  return new;
end;
$function$;

ALTER TABLE "public"."device_authorisations"
  ADD CONSTRAINT "device_authorisations_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."device_tokens"
  ADD CONSTRAINT "device_tokens_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX device_authorisations_pending_user_code_idx ON public.device_authorisations USING btree (user_code)
  WHERE (status = 'pending'::text);

CREATE INDEX device_authorisations_user_id_idx ON public.device_authorisations USING btree (user_id);

CREATE INDEX device_tokens_user_id_idx ON public.device_tokens USING btree (user_id)
  WHERE (revoked_at IS NULL);

CREATE TRIGGER device_authorisations_guard_update_trigger
  BEFORE UPDATE ON public.device_authorisations
  FOR EACH ROW
  EXECUTE FUNCTION private.device_authorisations_guard_update();

CREATE TRIGGER device_tokens_guard_update_trigger
  BEFORE UPDATE ON public.device_tokens
  FOR EACH ROW
  EXECUTE FUNCTION private.device_tokens_guard_update();

COMMENT ON COLUMN "public"."device_authorisations"."user_code" IS 'Normalized: uppercase, no dash. The CLI displays it as XXXX-XXXX.';

COMMENT ON COLUMN "public"."device_tokens"."display_prefix" IS 'First characters of the token, in clear, so the dashboard can list machines.';

COMMENT ON TABLE "public"."device_authorisations" IS 'RFC 8628 device authorization handshake behind varis login. Short-lived; expiry comes from expires_at.';

COMMENT ON TABLE "public"."device_tokens" IS 'CLI user tokens, one per signed-in machine. Prefix var_dt_. Hashed; expires 180 days after last use.';

GRANT EXECUTE ON FUNCTION "private"."device_authorisations_guard_update"() TO "postgres";

GRANT EXECUTE ON FUNCTION "private"."device_tokens_guard_update"() TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."device_authorisations" TO "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."device_tokens" TO "anon", "authenticated", "postgres", "service_role";

ALTER TABLE "public"."device_tokens"
  ADD CONSTRAINT "device_tokens_device_authorisation_id_fkey" FOREIGN KEY (device_authorisation_id) REFERENCES public.device_authorisations(id) ON DELETE SET NULL;
