-- Mints a developer key and returns the plaintext secret once.
--
-- security definer because it touches private.generate_secret and
-- private.hash_secret. It checks membership itself, since service_role carries
-- no user session and auth.uid() is null here.
create function public.create_developer_key(
  arg_owner_id text,
  arg_name text,
  arg_created_by_user_id uuid
)
returns table (key_id text, secret text, display_prefix text)
language plpgsql
volatile
security definer
set search_path = public, private
as $$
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
$$;

comment on function public.create_developer_key is
  'Creates a developer key and returns the secret once. Caps active keys at 10 per owner.';