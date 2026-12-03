-- supabase/tests/skill_uploads_test.sql
--
-- public.stale_skill_uploads: which staged upload files the
-- prune-skill-uploads job deletes, and who can ask.

begin;

-- Recount when you add or remove a test:
--   grep -cE '^select (has_|col_|is\(|isnt\(|ok\(|matches\(|throws_ok\(|lives_ok\(|results_eq\()' skill_uploads_test.sql
select plan(4);

insert into storage.buckets (id, name, public) values ('skills', 'skills', false)
on conflict (id) do nothing;

-- Two abandoned uploads, a fresh one, and a published version's file.
insert into storage.objects (bucket_id, name, created_at) values
  ('skills', 'uploads/var_ownr_ada00000000001/old-1/SKILL.md', now() - interval '3 days'),
  ('skills', 'uploads/var_ownr_ada00000000001/old-2/SKILL.md', now() - interval '25 hours'),
  ('skills', 'uploads/var_ownr_ada00000000001/new/SKILL.md', now() - interval '1 hour'),
  ('skills', 'var_skll_notes000000001/versions/abc/notes/SKILL.md', now() - interval '30 days');

select results_eq(
  $$select * from public.stale_skill_uploads()$$,
  $$values ('uploads/var_ownr_ada00000000001/old-1/SKILL.md'), ('uploads/var_ownr_ada00000000001/old-2/SKILL.md')$$,
  'staged files older than a day are stale, oldest first; fresh uploads and published versions are not'
);

select is(
  (select count(*)::integer from public.stale_skill_uploads(1)),
  1,
  'the limit caps one run'
);

select is(
  (select count(*)::integer from public.stale_skill_uploads(-5)),
  0,
  'a negative limit names nothing'
);

select ok(
  not has_function_privilege('authenticated', 'public.stale_skill_uploads(integer)', 'execute')
  and not has_function_privilege('anon', 'public.stale_skill_uploads(integer)', 'execute'),
  'only service_role asks'
);

select * from finish();
rollback;
