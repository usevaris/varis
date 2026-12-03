-- The life of a push from the GitHub publishing app. See
-- tables/018_github_deliveries.sql for why pushes are recorded before they're
-- processed, and lib/github/deliveries.ts for the processing.
--
--   record_github_delivery        the webhook writes the push down.
--   claim_github_delivery         a run takes it, under a lease.
--   due_github_deliveries         the retry job finds what no run finished.
--   set_github_delivery_check_run the run notes its check run.
--   record_github_delivery_error  the run failed; the lease stays.
--   finish_github_delivery        the run is done, or gave up.
--   rerun_github_delivery         someone re-ran the check on GitHub.
--   reopen_github_delivery        sends a push round again, after a
--                                 re-run or an approved skill link.
--
-- Security definer, service_role only.

-- record_github_delivery: writes a push down, unless it can't or needn't be
-- processed:
--
--   recorded       new; a run should claim it.
--   duplicate      seen before: a redelivery. Nothing to do.
--   not_connected  no owner connected the installation, or it's suspended
--                  or uninstalled. Nothing to do.
create or replace function public.record_github_delivery(
  arg_delivery_id text,
  arg_installation_id bigint,
  arg_repository_id bigint,
  arg_repository_full_name text,
  arg_head_sha text,
  arg_ref text,
  arg_sender_github_id bigint,
  arg_sender_login text
)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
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
$$;

comment on function public.record_github_delivery(text, bigint, bigint, text, text, text, bigint, text) is
  'Records a push from the publishing app. Returns recorded, duplicate, or not_connected.';

-- record_github_scan: what the connect-time scan read, recorded as a
-- finished push (status done, outcome accepted), so a link request can point
-- at it (L3). When a repository is connected and holds a skill whose name
-- matches one published from the dashboard, the owner is asked whether the
-- repository may update it; approving reopens this row and processes it like
-- the push it stands for, so the repository's copy publishes as the skill's
-- next version through the usual path.
--
-- Finished from the start, so the retry job never processes it on its own:
-- connecting a repository publishes nothing until the owner approves or
-- pushes. The ID names the installation, repository, and commit, so scanning
-- the same commit twice records one row. The sender is the member who
-- connected, matched to their GitHub account; a reopened run checks their
-- membership again. Returns the delivery ID, or null when the installation
-- isn't connected, or is suspended.
create or replace function public.record_github_scan(
  arg_installation_id bigint,
  arg_repository_id bigint,
  arg_repository_full_name text,
  arg_head_sha text,
  arg_ref text,
  arg_sender_github_id bigint,
  arg_sender_login text,
  arg_publisher_user_id uuid
)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  let_owner_id text;
  let_delivery_id text := format('scan-%s-%s-%s', arg_installation_id, arg_repository_id, arg_head_sha);
begin
  select gi.owner_id into let_owner_id
  from public.github_installations as gi
  where gi.id = arg_installation_id
    and gi.removed_at is null
    and gi.suspended_at is null;
  if let_owner_id is null then
    return null;
  end if;

  insert into public.github_deliveries (
    id, installation_id, owner_id, repository_id, repository_full_name,
    head_sha, ref, sender_github_id, sender_login, publisher_user_id,
    status, outcome, completed_at
  )
  values (
    let_delivery_id, arg_installation_id, let_owner_id, arg_repository_id,
    arg_repository_full_name, arg_head_sha, arg_ref, arg_sender_github_id,
    arg_sender_login, arg_publisher_user_id, 'done', 'accepted', now()
  )
  on conflict (id) do nothing;

  return let_delivery_id;
end;
$$;

comment on function public.record_github_scan(bigint, bigint, text, text, text, bigint, text, uuid) is
  'Records a connect-time scan of a repository as a finished push, for a link request to point at.';

-- claim_github_delivery: takes a pending delivery for one run, for
-- arg_lease_seconds. Returns no row when it's finished, or another run holds
-- it. Each claim counts as an attempt.
--
-- Returns what the run needs beyond the delivery itself: the owner's name for
-- messages, and the member who connected the installation, who hears about
-- rejected pushes.
create or replace function public.claim_github_delivery(
  arg_delivery_id text,
  arg_lease_seconds integer
)
returns table (
  id text,
  installation_id bigint,
  owner_id text,
  owner_name text,
  connected_by_user_id uuid,
  repository_id bigint,
  repository_full_name text,
  head_sha text,
  ref text,
  sender_github_id bigint,
  sender_login text,
  check_run_id bigint,
  attempts integer
)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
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
         c.repository_id, c.repository_full_name, c.head_sha, c.ref,
         c.sender_github_id, c.sender_login,
         c.check_run_id, c.attempts
  from claimed as c
  join public.owners as o on o.id = c.owner_id
  join public.github_installations as gi on gi.id = c.installation_id;
end;
$$;

comment on function public.claim_github_delivery(text, integer) is
  'Takes a pending GitHub delivery for one run under a lease. No row when finished or held.';

-- due_github_deliveries: pending deliveries no run holds, oldest first, for
-- the retry job to claim. A delivery younger than 30 seconds is left to the
-- webhook's own run, which claims it straight after answering GitHub.
create or replace function public.due_github_deliveries(arg_limit integer)
returns setof text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select d.id
  from public.github_deliveries as d
  where d.status = 'pending'
    and (d.locked_until is null or d.locked_until <= clock_timestamp())
    and d.received_at <= clock_timestamp() - interval '30 seconds'
  order by d.received_at
  limit least(greatest(coalesce(arg_limit, 0), 0), 100);
$$;

comment on function public.due_github_deliveries(integer) is
  'Pending GitHub deliveries no run holds, at least 30 seconds old, oldest first.';

-- set_github_delivery_check_run: notes the check run a run created, once. A
-- second call keeps the first ID, so a retry never points at a newer one.
create or replace function public.set_github_delivery_check_run(
  arg_delivery_id text,
  arg_check_run_id bigint
)
returns void
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  update public.github_deliveries
  set check_run_id = coalesce(check_run_id, arg_check_run_id)
  where id = arg_delivery_id;
$$;

comment on function public.set_github_delivery_check_run(text, bigint) is
  'Records the check run for a GitHub delivery, keeping the first one.';

-- record_github_delivery_error: a run failed partway. Notes why, and leaves
-- the lease in place, so the next try waits for it to run out.
create or replace function public.record_github_delivery_error(
  arg_delivery_id text,
  arg_error text
)
returns void
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  update public.github_deliveries
  set last_error = left(arg_error, 2000)
  where id = arg_delivery_id
    and status = 'pending';
$$;

comment on function public.record_github_delivery_error(text, text) is
  'Notes why a GitHub delivery run failed. The delivery stays pending.';

-- finish_github_delivery: ends a pending delivery.
--
--   done    with an outcome, and the publisher when one matched.
--   failed  gave up; arg_error says why.
--
-- Returns false when it was already finished.
create or replace function public.finish_github_delivery(
  arg_delivery_id text,
  arg_status text,
  arg_outcome text,
  arg_publisher_user_id uuid,
  arg_error text
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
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
$$;

comment on function public.finish_github_delivery(text, text, text, uuid, text) is
  'Ends a pending GitHub delivery as done (with an outcome) or failed. False when already finished.';

-- reopen_github_delivery: reopens a finished delivery as if it had just
-- arrived: pending, no attempts, no check run (the next run starts a new
-- one), no outcome. The sender stays, so the publisher is still whoever
-- pushed. Returns its ID, or null when it's still being processed, unknown,
-- or its installation has since been suspended or uninstalled. The last
-- error is kept, for a human.
create or replace function private.reopen_github_delivery(arg_delivery_id text)
returns text
language sql
volatile
set search_path = public, pg_temp
as $$
  update public.github_deliveries as d
  set status = 'pending',
      outcome = null,
      publisher_user_id = null,
      attempts = 0,
      locked_until = null,
      check_run_id = null,
      completed_at = null
  where d.id = arg_delivery_id
    and d.status <> 'pending'
    and exists (
      select 1
      from public.github_installations as gi
      where gi.id = d.installation_id
        and gi.removed_at is null
        and gi.suspended_at is null
    )
  returning d.id;
$$;

revoke all on function private.reopen_github_delivery(text) from public;

-- rerun_github_delivery: someone clicked Re-run on the Varis check on
-- GitHub. Reopens the delivery that check run reported on. GitHub may name
-- its placeholder ghost user as a re-run's sender, which is why the
-- original sender stays the publisher.
--
-- Returns the delivery's ID, or null when there's nothing to re-run: the
-- check run isn't one of this installation's, or reopen_github_delivery
-- refuses.
create or replace function public.rerun_github_delivery(
  arg_check_run_id bigint,
  arg_installation_id bigint
)
returns text
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select private.reopen_github_delivery(d.id)
  from public.github_deliveries as d
  where d.check_run_id = arg_check_run_id
    and d.installation_id = arg_installation_id;
$$;

comment on function public.rerun_github_delivery(bigint, bigint) is
  'Reopens the finished GitHub delivery behind a re-run check run. Returns its ID, or null.';

-- has_github_deliveries_due: whether a retry-github-deliveries run would find
-- anything, so the every-minute schedule calls the route only then. The same
-- test as due_github_deliveries. Security definer, for pg_cron alone.
create or replace function private.has_github_deliveries_due()
returns boolean
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.github_deliveries as d
    where d.status = 'pending'
      and (d.locked_until is null or d.locked_until <= clock_timestamp())
      and d.received_at <= clock_timestamp() - interval '30 seconds'
  );
$$;

comment on function private.has_github_deliveries_due() is
  'True when a GitHub delivery is waiting for a retry, so the retry cron calls the route only then.';

revoke all on function private.has_github_deliveries_due() from public;
