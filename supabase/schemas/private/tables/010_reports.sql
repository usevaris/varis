-- reports: what agents flag for a person to look at, for every product.
--
-- report_skill writes here today, and a service's report will too. It's a
-- queue for me to triage, never shown to anyone else, so it's private:
-- only public.submit_report writes it, and nothing reads it but me.
--
-- subject_id is the most specific thing reported, by its Varis ID: a skill
-- version (var_skvr_), a skill (var_skll_), or a service (var_serv_). The
-- prefix says what it is, so no per-product column or type is needed, and
-- the table never grows one. There's no foreign key for the same reason;
-- submit_report checks the subject exists before writing.
create table private.reports (
  id text primary key default private.generate_id('rprt')
    constraint reports_id_format check (id ~ '^var_rprt_[0-9A-Za-z]{14}$'),

  subject_id text not null
    constraint reports_subject_id_format check (subject_id ~ '^var_(skvr|skll|serv)_[0-9A-Za-z]{14}$'),

  -- The agent that reported it; its owner is on agents.
  agent_id text not null references public.agents (id) on delete restrict,

  -- abuse: harmful or deceptive content. security: a risk to the agent or
  -- its user. overreach: commands that do more than the skill says. other:
  -- anything else.
  reason text not null
    constraint reports_reason_known check (reason in ('abuse', 'security', 'overreach', 'other')),

  details text not null
    constraint reports_details_length check (char_length(details) between 1 and 2000),

  -- Set when we've dealt with it.
  resolved_at timestamptz,

  created_at timestamptz not null default now()
);

create index reports_open_idx on private.reports (created_at) where resolved_at is null;

alter table private.reports enable row level security;

comment on table private.reports is
  'Agents'' reports of skills, versions, and services, for manual triage. Written by public.submit_report only.';
