SET local check_function_bodies = off;

CREATE TABLE "public"."github_deliveries" (
  "id"                   text                     NOT NULL,
  "installation_id"      bigint                   NOT NULL,
  "owner_id"             text                     NOT NULL,
  "repository_id"        bigint                   NOT NULL,
  "repository_full_name" text                     NOT NULL,
  "head_sha"             text                     NOT NULL,
  "ref"                  text                     NOT NULL,
  "sender_github_id"     bigint                   NOT NULL,
  "sender_login"         text                     NOT NULL,
  "check_run_id"         bigint,
  "publisher_user_id"    uuid,
  "status"               text                     NOT NULL DEFAULT 'pending'::text,
  "outcome"              text,
  "attempts"             integer                  NOT NULL DEFAULT 0,
  "locked_until"         timestamp with time zone,
  "last_error"           text,
  "received_at"          timestamp with time zone NOT NULL DEFAULT now(),
  "completed_at"         timestamp with time zone,
  CONSTRAINT "github_deliveries_attempts_non_negative" CHECK ((attempts >= 0)),
  CONSTRAINT "github_deliveries_finished_shape" CHECK ((((status = 'pending'::text) = (completed_at IS NULL)) AND ((status <> 'done'::text) OR (outcome IS NOT NULL)))),
  CONSTRAINT "github_deliveries_head_sha_format" CHECK ((head_sha ~ '^([0-9a-f]{40}|[0-9a-f]{64})$'::text)),
  CONSTRAINT "github_deliveries_id_format" CHECK ((id ~ '^[0-9A-Za-z-]{1,100}$'::text)),
  CONSTRAINT "github_deliveries_last_error_length" CHECK ((char_length(last_error) <= 2000)),
  CONSTRAINT "github_deliveries_outcome" CHECK ((outcome = ANY (ARRAY['accepted'::text, 'unknown_sender'::text, 'not_member'::text]))),
  CONSTRAINT "github_deliveries_pkey" PRIMARY KEY (id),
  CONSTRAINT "github_deliveries_repository_full_name_format" CHECK ((repository_full_name ~ '^[^/\s]+/[^/\s]+$'::text)),
  CONSTRAINT "github_deliveries_status" CHECK ((status = ANY (ARRAY['pending'::text, 'done'::text, 'failed'::text])))
);

ALTER TABLE "public"."github_deliveries"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."github_installations" (
  "id"                   bigint                   NOT NULL,
  "owner_id"             text                     NOT NULL,
  "connected_by_user_id" uuid                     NOT NULL,
  "account_id"           bigint                   NOT NULL,
  "account_login"        text                     NOT NULL,
  "account_type"         text                     NOT NULL,
  "suspended_at"         timestamp with time zone,
  "removed_at"           timestamp with time zone,
  "created_at"           timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"           timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "github_installations_account_id_positive" CHECK ((account_id > 0)),
  CONSTRAINT "github_installations_account_login_length" CHECK (((char_length(account_login) >= 1) AND (char_length(account_login) <= 39))),
  CONSTRAINT "github_installations_account_type" CHECK ((account_type = ANY (ARRAY['User'::text, 'Organization'::text]))),
  CONSTRAINT "github_installations_id_positive" CHECK ((id > 0)),
  CONSTRAINT "github_installations_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."github_installations"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.has_github_deliveries_due()
  RETURNS boolean
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select exists (
    select 1
    from public.github_deliveries as d
    where d.status = 'pending'
      and (d.locked_until is null or d.locked_until <= clock_timestamp())
      and d.received_at <= clock_timestamp() - interval '30 seconds'
  );
$function$;

CREATE OR REPLACE FUNCTION public.claim_github_delivery (
  arg_delivery_id   text,
  arg_lease_seconds integer
)
  RETURNS TABLE (
    id                   text,
    installation_id      bigint,
    owner_id             text,
    owner_name           text,
    connected_by_user_id uuid,
    repository_full_name text,
    head_sha             text,
    sender_github_id     bigint,
    sender_login         text,
    check_run_id         bigint,
    attempts             integer
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
begin
  if arg_lease_seconds is null or arg_lease_seconds < 1 then
    raise exception 'invalid_lease' using errcode = '22023';
  end if;

  return query
  with claimed as (
    update public.github_deliveries as d
    set attempts = d.attempts + 1,
        locked_until = clock_timestamp() + make_interval(secs => arg_lease_seconds)
    where d.id = arg_delivery_id
      and d.status = 'pending'
      and (d.locked_until is null or d.locked_until <= clock_timestamp())
    returning d.*
  )
  select c.id, c.installation_id, c.owner_id, o.name, gi.connected_by_user_id,
         c.repository_full_name, c.head_sha, c.sender_github_id, c.sender_login,
         c.check_run_id, c.attempts
  from claimed as c
  join public.owners as o on o.id = c.owner_id
  join public.github_installations as gi on gi.id = c.installation_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.connect_github_installation (
  arg_installation_id bigint,
  arg_owner_id        text,
  arg_user_id         uuid,
  arg_account_id      bigint,
  arg_account_login   text,
  arg_account_type    text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_existing_owner_id text;
begin
  if not public.is_member(arg_owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  insert into public.github_installations (
    id, owner_id, connected_by_user_id, account_id, account_login, account_type
  )
  values (
    arg_installation_id, arg_owner_id, arg_user_id,
    arg_account_id, arg_account_login, arg_account_type
  )
  on conflict (id) do nothing;

  if found then
    return 'connected';
  end if;

  select gi.owner_id into let_existing_owner_id
  from public.github_installations as gi
  where gi.id = arg_installation_id
  for update;

  if let_existing_owner_id <> arg_owner_id then
    raise exception 'installation_taken'
      using errcode = '23505',
            detail = 'Another workspace already connected this GitHub installation.';
  end if;

  update public.github_installations
  set account_login = arg_account_login,
      account_type = arg_account_type,
      updated_at = now()
  where id = arg_installation_id;

  return 'already_connected';
end;
$function$;

CREATE OR REPLACE FUNCTION public.due_github_deliveries (
  arg_limit integer
)
  RETURNS SETOF text
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  select d.id
  from public.github_deliveries as d
  where d.status = 'pending'
    and (d.locked_until is null or d.locked_until <= clock_timestamp())
    and d.received_at <= clock_timestamp() - interval '30 seconds'
  order by d.received_at
  limit least(greatest(coalesce(arg_limit, 0), 0), 100);
$function$;

CREATE OR REPLACE FUNCTION public.finish_github_delivery (
  arg_delivery_id       text,
  arg_status            text,
  arg_outcome           text,
  arg_publisher_user_id uuid,
  arg_error             text
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
begin
  if arg_status not in ('done', 'failed') then
    raise exception 'invalid_delivery_status' using errcode = '22023';
  end if;

  update public.github_deliveries
  set status = arg_status,
      outcome = arg_outcome,
      publisher_user_id = arg_publisher_user_id,
      last_error = coalesce(left(arg_error, 2000), last_error),
      locked_until = null,
      completed_at = now()
  where id = arg_delivery_id
    and status = 'pending';

  return found;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_github_delivery (
  arg_delivery_id          text,
  arg_installation_id      bigint,
  arg_repository_id        bigint,
  arg_repository_full_name text,
  arg_head_sha             text,
  arg_ref                  text,
  arg_sender_github_id     bigint,
  arg_sender_login         text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_owner_id text;
begin
  select gi.owner_id into let_owner_id
  from public.github_installations as gi
  where gi.id = arg_installation_id
    and gi.removed_at is null
    and gi.suspended_at is null;

  if let_owner_id is null then
    return 'not_connected';
  end if;

  insert into public.github_deliveries (
    id, installation_id, owner_id, repository_id, repository_full_name,
    head_sha, ref, sender_github_id, sender_login
  )
  values (
    arg_delivery_id, arg_installation_id, let_owner_id, arg_repository_id,
    arg_repository_full_name, arg_head_sha, arg_ref, arg_sender_github_id,
    arg_sender_login
  )
  on conflict (id) do nothing;

  return case when found then 'recorded' else 'duplicate' end;
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_github_delivery_error (
  arg_delivery_id text,
  arg_error       text
)
  RETURNS void
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  update public.github_deliveries
  set last_error = left(arg_error, 2000)
  where id = arg_delivery_id
    and status = 'pending';
$function$;

CREATE OR REPLACE FUNCTION public.record_github_installation_event (
  arg_installation_id bigint,
  arg_action          text
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
begin
  if arg_action not in ('deleted', 'suspend', 'unsuspend') then
    raise exception 'invalid_installation_action' using errcode = '22023';
  end if;

  update public.github_installations
  set removed_at = case
        when arg_action = 'deleted' then coalesce(removed_at, now())
        else removed_at
      end,
      suspended_at = case
        when arg_action = 'suspend' then coalesce(suspended_at, now())
        when arg_action = 'unsuspend' then null
        else suspended_at
      end,
      updated_at = now()
  where id = arg_installation_id;

  return found;
end;
$function$;

CREATE OR REPLACE FUNCTION public.rerun_github_delivery (
  arg_check_run_id    bigint,
  arg_installation_id bigint
)
  RETURNS text
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  update public.github_deliveries as d
  set status = 'pending',
      outcome = null,
      publisher_user_id = null,
      attempts = 0,
      locked_until = null,
      check_run_id = null,
      completed_at = null
  where d.check_run_id = arg_check_run_id
    and d.installation_id = arg_installation_id
    and d.status <> 'pending'
    and exists (
      select 1
      from public.github_installations as gi
      where gi.id = d.installation_id
        and gi.removed_at is null
        and gi.suspended_at is null
    )
  returning d.id;
$function$;

CREATE OR REPLACE FUNCTION public.set_github_delivery_check_run (
  arg_delivery_id  text,
  arg_check_run_id bigint
)
  RETURNS void
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
  update public.github_deliveries
  set check_run_id = coalesce(check_run_id, arg_check_run_id)
  where id = arg_delivery_id;
$function$;

ALTER TABLE "public"."github_deliveries"
  ADD CONSTRAINT "github_deliveries_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;

ALTER TABLE "public"."github_deliveries"
  ADD CONSTRAINT "github_deliveries_publisher_user_id_fkey" FOREIGN KEY (publisher_user_id) REFERENCES public.users(id);

ALTER TABLE "public"."github_installations"
  ADD CONSTRAINT "github_installations_connected_by_user_id_fkey" FOREIGN KEY (connected_by_user_id) REFERENCES public.users(id);

ALTER TABLE "public"."github_installations"
  ADD CONSTRAINT "github_installations_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES public.owners(id) ON DELETE CASCADE;

ALTER TABLE "public"."github_deliveries"
  ADD CONSTRAINT "github_deliveries_installation_id_fkey" FOREIGN KEY (installation_id) REFERENCES public.github_installations(id);

CREATE INDEX github_deliveries_check_run_id_idx ON public.github_deliveries USING btree (check_run_id);

CREATE INDEX github_deliveries_installation_id_idx ON public.github_deliveries USING btree (installation_id);

CREATE INDEX github_deliveries_owner_id_idx ON public.github_deliveries USING btree (owner_id);

CREATE INDEX github_deliveries_pending_idx ON public.github_deliveries USING btree (received_at)
  WHERE (status = 'pending'::text);

CREATE INDEX github_deliveries_publisher_user_id_idx ON public.github_deliveries USING btree (publisher_user_id);

CREATE INDEX github_installations_connected_by_user_id_idx ON public.github_installations USING btree (connected_by_user_id);

CREATE INDEX github_installations_owner_id_idx ON public.github_installations USING btree (owner_id);

CREATE POLICY "github_installations_select_member" ON "public"."github_installations"
  FOR SELECT
  TO "authenticated"
  USING (public.is_member(owner_id));

COMMENT ON FUNCTION "private"."has_github_deliveries_due"() IS 'True when a GitHub delivery is waiting for a retry, so the retry cron calls the route only then.';

COMMENT ON FUNCTION "public"."claim_github_delivery"(text, integer) IS 'Takes a pending GitHub delivery for one run under a lease. No row when finished or held.';

COMMENT ON FUNCTION "public"."connect_github_installation"(bigint, text, uuid, bigint, text, text) IS 'Connects a verified GitHub installation to an owner the user belongs to. Returns connected or already_connected.';

COMMENT ON FUNCTION "public"."due_github_deliveries"(integer) IS 'Pending GitHub deliveries no run holds, at least 30 seconds old, oldest first.';

COMMENT ON FUNCTION "public"."finish_github_delivery"(text, text, text, uuid, text) IS 'Ends a pending GitHub delivery as done (with an outcome) or failed. False when already finished.';

COMMENT ON FUNCTION "public"."record_github_delivery"(text, bigint, bigint, text, text, text, bigint, text) IS 'Records a push from the publishing app. Returns recorded, duplicate, or not_connected.';

COMMENT ON FUNCTION "public"."record_github_delivery_error"(text, text) IS 'Notes why a GitHub delivery run failed. The delivery stays pending.';

COMMENT ON FUNCTION "public"."record_github_installation_event"(bigint, text) IS 'Records an uninstall, suspension, or unsuspension from the installation webhook. False when no owner connected it.';

COMMENT ON FUNCTION "public"."rerun_github_delivery"(bigint, bigint) IS 'Reopens the finished GitHub delivery behind a re-run check run. Returns its ID, or null.';

COMMENT ON FUNCTION "public"."set_github_delivery_check_run"(text, bigint) IS 'Records the check run for a GitHub delivery, keeping the first one.';

COMMENT ON TABLE "public"."github_deliveries" IS 'Pushes from the GitHub publishing app, recorded on arrival and processed after the webhook answers.';

COMMENT ON TABLE "public"."github_installations" IS 'GitHub accounts connected through the publishing app, each to one owner.';

REVOKE ALL ON FUNCTION "private"."has_github_deliveries_due"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "private"."has_github_deliveries_due"() TO "postgres";

REVOKE ALL ON FUNCTION "public"."claim_github_delivery"(text, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."claim_github_delivery"(text, integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."connect_github_installation"(bigint, text, uuid, bigint, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."connect_github_installation"(bigint, text, uuid, bigint, text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."due_github_deliveries"(integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."due_github_deliveries"(integer) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."finish_github_delivery"(text, text, text, uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."finish_github_delivery"(text, text, text, uuid, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."record_github_delivery"(text, bigint, bigint, text, text, text, bigint, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."record_github_delivery"(text, bigint, bigint, text, text, text, bigint, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."record_github_delivery_error"(text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."record_github_delivery_error"(text, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."record_github_installation_event"(bigint, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."record_github_installation_event"(bigint, text) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."rerun_github_delivery"(bigint, bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."rerun_github_delivery"(bigint, bigint) TO "postgres", "service_role";

REVOKE ALL ON FUNCTION "public"."set_github_delivery_check_run"(text, bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."set_github_delivery_check_run"(text, bigint) TO "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."github_deliveries" TO "anon", "authenticated", "postgres", "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."github_installations" TO "anon", "authenticated", "postgres", "service_role";

SELECT
  cron.schedule_in_database('retry-github-deliveries', '* * * * *', 'select private.call_job(''retry-github-deliveries'') where private.has_github_deliveries_due()', 'postgres',
  NULL, true);
