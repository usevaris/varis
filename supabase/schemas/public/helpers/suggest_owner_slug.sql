-- suggest_owner_slug: the slug to prefill when a member picks their owner's.
--
-- The dashboard asks for a slug the first time a member links GitHub,
-- connects a repository, or uploads a skill, and prefills this. It's a
-- suggestion only: nothing is written, and the member may type another, such
-- as their organisation's GitHub name instead of their own.
--
-- The first of these that gives a usable slug:
--
--   1. The user's GitHub username, lowercased, from their GitHub identity.
--      Read from auth.identities, which Supabase Auth writes from GitHub's
--      answer, never from user metadata, which users can edit.
--   2. Their first and last name, joined by a hyphen, lowercased, with every
--      run of other characters turned into one hyphen: "Augustine Ojeh" is
--      augustine-ojeh.
--   3. The local part of their email: gx.tn@example.com is gx-tn.
--
-- If that slug is taken or reserved (private.is_reserved_owner_slug), a
-- hyphen and a random four-digit number follow it: augustine-ojeh-4821.
--
-- Returns null if nothing usable comes out, or if 20 random numbers in a row
-- are taken. The member then types one.
--
-- Letters outside a to z, such as accented ones, become hyphens: no unaccent
-- extension is installed, and a suggestion only has to be acceptable.
--
-- Takes the user rather than the owner, because the GitHub identity and the
-- name belong to the user. service_role only: the dashboard calls it after
-- resolving the session, and it reveals nothing that isn't public anyway,
-- since slugs are.
create or replace function public.suggest_owner_slug(arg_user_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = public, auth, private, pg_temp
as $$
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
$$;

comment on function public.suggest_owner_slug(uuid) is
  'A slug to prefill: the GitHub username, else first-last, else the email local part, suffixed when taken or reserved. Writes nothing.';
