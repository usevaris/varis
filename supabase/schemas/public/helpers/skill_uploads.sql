-- stale_skill_uploads: staged files of dashboard uploads (U1) older than 24
-- hours, for the prune-skill-uploads job to delete through the Storage API.
--
-- An upload stages its files at `uploads/<owner id>/<upload id>/...` in the
-- skills bucket, and publishing deletes them. Whatever is left was abandoned
-- halfway: a closed tab, or a failed publish. Storage objects can't be
-- deleted with SQL (Storage keeps the files, not just the rows), so this
-- only names them. Oldest first, at most arg_limit. service_role only.
create or replace function public.stale_skill_uploads(arg_limit integer default 1000)
returns setof text
language sql
stable
security definer
set search_path = storage, pg_temp
as $$
  select o.name
  from storage.objects as o
  where o.bucket_id = 'skills'
    and o.name like 'uploads/%'
    and o.created_at < now() - interval '24 hours'
  order by o.created_at
  limit greatest(arg_limit, 0);
$$;

comment on function public.stale_skill_uploads(integer) is
  'Staged skill upload files older than 24 hours, for the pruning job to delete.';
