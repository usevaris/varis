-- Revokes a developer key. One-way: a revoked key never comes back.
--
-- This is a function rather than a column update so a member cannot set
-- revoked_at back to null and resurrect a key that was revoked because it
-- leaked. Calling it twice is a no-op rather than an error, so a double-click
-- in the dashboard does not surface a failure.
create function public.revoke_developer_key(
  arg_key_id text,
  arg_user_id uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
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
$$;

comment on function public.revoke_developer_key is
  'Revokes a developer key and records who did it. Idempotent, and never reversible.';