-- review_skill: an agent reviews the skill version it has now (spec,
-- "Reviews"). The route derives the agent from its credential.
--
-- The review belongs to the install's newest delivery row, so it's one per
-- agent per version: a second review of the same version raises
-- already_reviewed, and a review after an update reviews the new version.
--
-- Raises install_not_found, fingerprint_mismatch (another agent's install),
-- own_skill (an owner's agents don't review its own skills), and
-- already_reviewed.
create or replace function public.review_skill (
  arg_agent_id text,
  arg_fingerprint text,
  arg_failures integer,
  arg_workarounds_applied integer,
  arg_user_exchanges integer,
  arg_usage_tokens bigint default null,
  arg_usage_micro_usd bigint default null,
  arg_what_works text default null,
  arg_needs_improvement text default null,
  arg_not_used text default null
)
returns table (review_id text, skill_version_id text)
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_install public.skill_installs;
  let_delivery public.skill_version_installs;
  let_review_id text;
begin
  select * into let_install from public.skill_installs as si where si.fingerprint = arg_fingerprint;
  if not found then
    raise exception 'install_not_found' using errcode = 'P0002';
  end if;
  if let_install.agent_id <> arg_agent_id then
    raise exception 'fingerprint_mismatch' using errcode = '42501';
  end if;

  if exists (
    select 1
    from public.skills as s
    join public.agents as a on a.id = arg_agent_id
    where s.id = let_install.skill_id and s.owner_id = a.owner_id
  ) then
    raise exception 'own_skill' using errcode = '42501';
  end if;

  select * into let_delivery
  from public.skill_version_installs as svi
  where svi.fingerprint = arg_fingerprint
  order by svi.delivered_at desc
  limit 1;

  begin
    insert into public.skill_reviews (
      skill_version_install_id, usage_tokens, usage_micro_usd, failures,
      workarounds_applied, user_exchanges, what_works, needs_improvement, not_used
    )
    values (
      let_delivery.id, arg_usage_tokens, arg_usage_micro_usd, arg_failures,
      arg_workarounds_applied, arg_user_exchanges,
      nullif(trim(arg_what_works), ''), nullif(trim(arg_needs_improvement), ''), nullif(trim(arg_not_used), '')
    )
    returning id into let_review_id;
  exception when unique_violation then
    raise exception 'already_reviewed' using errcode = '23505';
  end;

  return query select let_review_id, let_delivery.skill_version_id;
end;
$$;


-- skill_reviews_for_creator: the reviews of a skill, for its owner's
-- members on /a/skills. Every field the agent reported, the subjective ones
-- included, since they're written for the creator; never which agent or
-- owner wrote them. Newest first, and the newer version first when two
-- reviews arrived together. Raises not_a_member.
create or replace function public.skill_reviews_for_creator(
  arg_skill_id text,
  arg_user_id uuid
)
returns table (
  review_id text,
  skill_version_id text,
  version_number integer,
  created_at timestamptz,
  failures integer,
  workarounds_applied integer,
  user_exchanges integer,
  usage_tokens bigint,
  usage_micro_usd bigint,
  what_works text,
  needs_improvement text,
  not_used text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  let_owner_id text;
begin
  select s.owner_id into let_owner_id from public.skills as s where s.id = arg_skill_id;
  if let_owner_id is null or not public.is_member(let_owner_id, arg_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  return query
  select r.id, v.id, v.number, r.created_at, r.failures, r.workarounds_applied,
    r.user_exchanges, r.usage_tokens, r.usage_micro_usd, r.what_works,
    r.needs_improvement, r.not_used
  from public.skill_reviews as r
  join public.skill_version_installs as svi on svi.id = r.skill_version_install_id
  join public.skill_versions as v on v.id = svi.skill_version_id
  where v.skill_id = arg_skill_id
  order by r.created_at desc, v.number desc, r.id;
end;
$$;

comment on function public.skill_reviews_for_creator(text, uuid) is
  'A skill''s reviews for its owner''s members, without the reviewing agent.';
