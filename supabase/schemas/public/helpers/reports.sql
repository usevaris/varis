-- submit_report: an agent flags a skill, a skill version, or a service for
-- a person to look at (Q25). Stored in private.reports; the route then
-- queues an email to PLATFORM_ALERT_EMAIL. The route derives the agent from
-- its credential.
--
-- Raises subject_not_found when the ID's prefix is unknown or nothing has
-- that ID, since private.reports keeps no foreign key to check it.
create or replace function public.submit_report (
  arg_agent_id text,
  arg_subject_id text,
  arg_reason text,
  arg_details text
)
returns text
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  let_exists boolean;
  let_report_id text;
begin
  let_exists := case split_part(arg_subject_id, '_', 2)
    when 'skvr' then exists (select 1 from public.skill_versions as v where v.id = arg_subject_id)
    when 'skll' then exists (select 1 from public.skills as s where s.id = arg_subject_id)
    when 'serv' then exists (select 1 from public.services as s where s.id = arg_subject_id)
    else false
  end;
  if not let_exists then
    raise exception 'subject_not_found' using errcode = 'P0002';
  end if;

  insert into private.reports (subject_id, agent_id, reason, details)
  values (arg_subject_id, arg_agent_id, arg_reason, trim(arg_details))
  returning id into let_report_id;

  return let_report_id;
end;
$$;
