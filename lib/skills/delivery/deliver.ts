import "server-only";
import { createHash } from "node:crypto";
import { adminClient } from "@/lib/supabase/admin";
import { buildBundle } from "./bundle";
import { storageKey, supabaseSkillStore } from "../publishing/store";
import { type TarFile, tarGzip } from "./tar";

// Delivering a version to an agent: everything a bundle needs, read from the
// database (one query) and the skills bucket on service_role, built into a
// .tar.gz.
// get_skill (Phase 9) calls deliveredArchive for the archive's SHA-256 and
// the link; the link's route calls it again to serve the same bytes.

export type DeliveredBundle = {
  /** The skill's name: the folder the bundle sits in. */
  skillName: string;
  /** Every file, each path under the skill's name. */
  files: TarFile[];
  /** The version's publish time, which stamps every archive entry. */
  publishedAt: Date;
};

export type DeliveredArchive = {
  /** The skill's name: the folder the archive unpacks to. */
  skillName: string;
  bytes: Buffer;
  /** Hex SHA-256 of `bytes`, for the agent to check the download. */
  sha256: string;
};

/**
 * A version with its skill and owner, embedded upwards: skill_versions
 * references skills, which references owners.
 */
type VersionRow = {
  number: number;
  storage_prefix: string;
  files: { path: string; executable: boolean }[];
  license_spdx_id: string | null;
  license_file: string | null;
  created_at: string;
  skills: {
    id: string;
    name: string;
    description: string;
    /** The same moment as the first version's: publish_skill writes both together. */
    created_at: string;
    owners: { name: string; slug: string | null };
  };
};

/** One agent's bundle of a version, as a .tar.gz, or null when the version doesn't exist. */
export async function deliveredArchive(
  args: { versionId: string; fingerprint: string },
): Promise<DeliveredArchive | null> {
  const bundle = await deliveredBundle(args);
  if (!bundle) return null;
  const bytes = tarGzip(bundle.files, bundle.publishedAt);
  return { skillName: bundle.skillName, bytes, sha256: createHash("sha256").update(bytes).digest("hex") };
}

/** One agent's bundle of a version, as files, or null when the version doesn't exist. */
export async function deliveredBundle(
  args: { versionId: string; fingerprint: string },
): Promise<DeliveredBundle | null> {
  // The version, its skill, and the skill's owner, in one read.
  const { data: version, error } = await adminClient()
    .from("skill_versions")
    .select(
      "number, storage_prefix, files, license_spdx_id, license_file, created_at, " +
        "skills (id, name, description, created_at, owners (name, slug))",
    )
    .eq("id", args.versionId)
    .maybeSingle()
    .overrideTypes<VersionRow, { merge: false }>();
  if (error) throw new Error(`skill_versions read failed: ${error.code}`);
  if (!version) return null;
  const skill = version.skills;

  // Build the bundle from the stored files, then archive it. The version's
  // own publish time stamps every entry, so the same version and
  // fingerprint always give the same archive.
  const files = await buildBundle({
    skill: {
      id: skill.id,
      name: skill.name,
      description: skill.description,
      ownerName: skill.owners.name,
      ownerSlug: skill.owners.slug,
    },
    version: {
      number: version.number,
      files: version.files,
      licence: { spdxId: version.license_spdx_id, file: version.license_file },
      firstVersionYear: new Date(skill.created_at).getUTCFullYear(),
    },
    fingerprint: args.fingerprint,
    read: (path) =>
      supabaseSkillStore.downloadObject(
        storageKey(version.storage_prefix, path),
      ),
  });
  return { skillName: skill.name, files, publishedAt: new Date(version.created_at) };
}
