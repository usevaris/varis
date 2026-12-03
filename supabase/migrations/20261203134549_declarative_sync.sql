SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.approve_skill_link (
  arg_request_id bigint,
  arg_user_id    uuid
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
  AS $function$
declare
  let_skill public.skills%rowtype;
  let_repository_id bigint;
  let_delivery_id text;
begin
  select s.* into let_skill
  from public.skill_link_requests as r
  join public.skills as s on s.id = r.skill_id
  where r.id = arg_request_id and r.status = 'pending'
  for update of r, s;
  if not found then
    raise exception 'link_request_not_found' using errcode = 'P0002';
  end if;

  if not public.is_member(let_skill.owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if let_skill.github_repository_id is not null then
    raise exception 'skill_already_linked'
      using errcode = 'P0001',
            detail = coalesce(private.github_repository_full_name(let_skill.github_repository_id), '');
  end if;

  select d.repository_id into let_repository_id
  from public.skill_link_requests as r
  join public.github_deliveries as d on d.id = r.github_delivery_id
  where r.id = arg_request_id;

  update public.skills
  set github_repository_id = let_repository_id, updated_at = now()
  where id = let_skill.id;

  update public.skill_link_requests as r
  set status = case when r.id = arg_request_id then 'approved' else 'declined' end,
      decided_by_user_id = arg_user_id,
      decided_at = now(),
      updated_at = now()
  where r.skill_id = let_skill.id and r.status = 'pending';

  -- The repository's latest push, finished or not. A push still waiting
  -- (a newer one, or one an earlier approval in the same batch reopened)
  -- publishes with this link when it runs, so reopening does nothing and
  -- this returns null. Never an older push: its files would be stale.
  select d.id into let_delivery_id
  from public.github_deliveries as d
  where d.repository_id = let_repository_id
  order by d.received_at desc
  limit 1;

  return private.reopen_github_delivery(let_delivery_id);
end;
$function$;

COMMENT ON FUNCTION "public"."approve_skill_link"(bigint, uuid) IS 'Links a dashboard skill to the repository that asked, and reopens its latest push. Returns that delivery ID, or null when the latest push is still waiting to run.';
