-- Row-level security for developer_keys.
--
-- No insert policy: keys are minted by create_developer_key, which enforces the
-- 10-key cap. No update policy: revocation goes through revoke_developer_key,
-- so revoked_at can never be set back to null.

alter table public.developer_keys enable row level security;

create policy developer_keys_select_member
  on public.developer_keys
  for select
  to authenticated
  using (public.is_member(owner_id));

-- RLS gates rows, not columns. Without this grant, a member selecting * reads
-- every hash for their owner. The hash is useless for authenticating, but it is
-- offline-crackable and has no reason to leave the database.
revoke select on public.developer_keys from authenticated;
grant select (
  id, owner_id, created_by_user_id, name, display_prefix, scopes,
  last_used_at, revoked_at, revoked_by_user_id, created_at
) on public.developer_keys to authenticated;