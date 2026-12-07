-- skill_versions: immutable snapshots of a skill's content.
--
-- A version exists only when the bundle hash changes: a push that changes
-- nothing, or only the price or categories in SKILL.md's metadata, makes
-- none. The bundle hash covers the files as stored, never what Varis injects
-- at delivery (lib/skills/publishing/hashes.ts).
--
-- FILES. The bytes are in the private skills bucket, under storage_prefix:
-- <skill id>/versions/<bundle hash>/<skill name>/. The folder is named by
-- the bundle hash, not the version number, because the hash fixes the
-- content: two runs racing to publish, or a retry after a crash, write the
-- same bytes to the same keys, so one never overwrites another's files.
--
-- `files` lists them: [{ "path", "blob_sha", "size", "executable" }], paths
-- relative to the skill folder. Storage can't answer what the list does
-- without downloading every file: each file's Git blob SHA, which tells what
-- changed since the last version, which files to copy rather than fetch
-- again, and which skill a renamed one came from; and the executable bit,
-- which delivery restores.
--
-- Immutable: skill_versions_guard_update lets only status move, for the
-- validation stage. A blocked or held version is never delivered; agents
-- keep the last approved one.
create table public.skill_versions (
  id text primary key default private.generate_id('skvr')
    constraint skill_versions_id_format check (id ~ '^var_skvr_[0-9A-Za-z]{14}$'),

  skill_id text not null references public.skills (id) on delete cascade,

  -- 1, 2, 3, per skill.
  number integer not null
    constraint skill_versions_number_positive check (number >= 1),

  bundle_hash text not null
    constraint skill_versions_bundle_hash_format check (bundle_hash ~ '^[0-9a-f]{64}$'),

  -- Where the files are in the skills bucket, ending in a slash.
  storage_prefix text not null,

  files jsonb not null
    constraint skill_versions_files_shape check (
      jsonb_typeof(files) = 'array' and jsonb_array_length(files) between 1 and 200
    ),

  -- SKILL.md's hash with its name line removed, so rename detection matches
  -- a renamed skill to its old one without downloading either.
  skill_md_hash text not null
    constraint skill_versions_skill_md_hash_format check (skill_md_hash ~ '^[0-9a-f]{64}$'),

  -- How the licence settled at publish (lib/skills/publishing/license.ts), so delivery
  -- doesn't rerun the rules against a newer SPDX list. Every bundle carries
  -- a licence file, and its frontmatter `license` names it:
  --   license_file     the creator's own file, which ships as it is. Null
  --                    when delivery generates LICENSE.txt instead.
  --   license_spdx_id  the SPDX identifier the frontmatter names, such as
  --                    MIT, for the listing. With no license_file, delivery
  --                    generates LICENSE.txt from its template; with
  --                    neither, from Varis's default.
  license_spdx_id text,
  license_file text,

  -- The validation stage's verdict. Every version is approved until it's
  -- designed (validateSkillVersion).
  status text not null
    constraint skill_versions_status check (status in ('approved', 'held', 'blocked')),

  -- The update tier, decided once at publish time (lib/skills/publishing/updates.ts).
  -- Null for a skill's first version, which nothing updates from.
  tier text
    constraint skill_versions_tier check (tier in ('free', 'qualifying', 'overhaul')),

  -- How much this update changed, in basis points (1% is 100) of the
  -- previous version's bytes: bytes added plus removed, from a line diff
  -- (lib/skills/publishing/diff.ts). Over 10000 for a rewrite. Kept because a later
  -- update's tier sums it since the last qualifying update, and working it
  -- out again would mean downloading every version. Null with the tier.
  change_basis_points integer
    constraint skill_versions_change_basis_points_positive check (change_basis_points >= 0),

  -- The member who published it.
  created_by_user_id uuid not null references public.users (id),

  -- The push it came from, which gives the repository, commit, pusher, and
  -- publisher for the version history. Null for an upload.
  github_delivery_id text references public.github_deliveries (id),

  created_at timestamptz not null default now(),

  constraint skill_versions_number_unique unique (skill_id, number),

  constraint skill_versions_tier_shape check ((tier is null) = (change_basis_points is null)),

  constraint skill_versions_storage_prefix_shape check (
    storage_prefix like skill_id || '/versions/' || bundle_hash || '/%/'
  )
);

create index skill_versions_github_delivery_id_idx
  on public.skill_versions (github_delivery_id);

create index skill_versions_created_by_user_id_idx
  on public.skill_versions (created_by_user_id);

comment on table public.skill_versions is
  'Immutable snapshots of a skill''s content, one per bundle hash change, with their file list. Only status ever changes.';
