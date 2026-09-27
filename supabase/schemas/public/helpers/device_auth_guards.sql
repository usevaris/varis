-- The rules that make the device flow single-use and tamper-proof.
--
-- Without these, "a device code works exactly once" and "a token's owner never
-- changes" would be conventions in route handlers. As triggers they hold for
-- every writer, including a hand-typed SQL fix.

-- device_authorisations ------------------------------------------------------
--
-- Allowed:
--   pending  -> approved | denied   before expires_at
--   approved -> consumed            before expires_at
--   polling bookkeeping (last_polled_at, polling_interval_seconds) any time
--
-- Everything else is rejected, including any move out of denied or consumed.
-- A second exchange of the same device code is a consumed -> consumed write,
-- which the token endpoint never attempts: it updates only where the status is
-- approved, so the second attempt matches no row.
create or replace function private.device_authorisations_guard_update ()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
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
$$;

create trigger device_authorisations_guard_update_trigger
  before update on public.device_authorisations
  for each row
  execute function private.device_authorisations_guard_update();

-- device_tokens --------------------------------------------------------------
--
-- Allowed: last_used_at, expires_at (sliding expiry), and setting revoked_at
-- once. The hash, the user, and the issuing handshake never change, so a
-- token can never be re-pointed at another person.
create or replace function private.device_tokens_guard_update ()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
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
$$;

create trigger device_tokens_guard_update_trigger
  before update on public.device_tokens
  for each row
  execute function private.device_tokens_guard_update();
