import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import type { PublishRequest, PublishResult, SkillStore, StoredSkill } from "./pipeline";

// Where skills are kept: the layout of the private skills bucket, then the
// pipeline's database and Storage on service_role, through the functions in
// supabase/schemas/public/helpers/skills.sql. lib/skills/publishing/pipeline.ts
// decides; this writes.
//
// STORAGE LAYOUT ---------------------------------------------------------------
//
// A skill's files live in the private `skills` bucket:
//
//   <skill id>/versions/<bundle hash>/<skill name>/<path in the skill>
//
// e.g. var_skll_gRte65gstYebbfR/versions/3f9a.../frontend-design/SKILL.md
//
// One folder per skill, one per version inside it, and the skill's own
// folder inside that, ready to deliver. The version folder is named by the
// bundle hash rather than the version number because the hash fixes the
// content: two runs racing to publish, or a retry after a crash, write the
// same bytes to the same keys, so neither can ever overwrite the other's
// files. The version number lives in the database (skill_versions).
//
// Storage accepts only some characters in a key (letters, digits, and
// _ / ! . * ' ( ) space & $ = @ ; : + , ? -). A path with any other
// character, such as `#` or `é`, has each of its UTF-8 bytes written as `!`
// and two hex digits, and `!` itself as `!21`, so every path still has one
// key of its own. Delivery reads paths from the database, so the encoding
// never reaches an agent.

/** The private bucket holding every skill's files. */
export const SKILLS_BUCKET = "skills";

/** A version's folder in the bucket, ending in a slash. */
export function versionStoragePrefix(skillId: string, bundleHash: string, skillName: string): string {
  return `${skillId}/versions/${bundleHash}/${skillName}/`;
}

/** Characters Storage accepts in a key, minus `!`, which escapes the rest. */
const SAFE = /[A-Za-z0-9_/.*'() &$=@;:+,?-]/;

/** A file's object key under a version's prefix. */
export function storageKey(prefix: string, path: string): string {
  // Go through the path one character at a time. A safe character is kept
  // as it is. Anything else is turned into its UTF-8 bytes, and each byte is
  // written as `!` and two hex digits: "#" becomes "!23", "é" (two bytes)
  // becomes "!C3!A9". `!` isn't in SAFE, so it's encoded too, as "!21",
  // which keeps every path's key different from every other's.
  let encoded = "";
  for (const char of path) {
    if (SAFE.test(char)) {
      encoded += char;
      continue;
    }
    for (const byte of new TextEncoder().encode(char)) {
      encoded += `!${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }
  return `${prefix}${encoded}`;
}

// THE STORE --------------------------------------------------------------------

/** Another run published the skill first. The whole run is retried. */
export class SkillVersionConflictError extends Error {
  constructor(readonly skillName: string) {
    super(`Another run published ${skillName} first`);
    this.name = "SkillVersionConflictError";
  }
}

/** One entry of skill_versions.files. */
type VersionFile = { path: string; blob_sha: string; size: number; executable: boolean };

type SkillRow = {
  id: string;
  name: string;
  github_repository_id: number | null;
  deprecated_at: string | null;
  successor_skill_id: string | null;
  last_tree_sha: string | null;
  price_credits: number;
};

type VersionRow = {
  id: string;
  skill_id: string;
  tier: string | null;
  change_basis_points: number | null;
  number: number;
  bundle_hash: string;
  storage_prefix: string;
  files: VersionFile[];
  skill_md_hash: string;
  github_delivery_id: string | null;
};

export const supabaseSkillStore: SkillStore = {
  /**
   * Everything the pipeline needs to know about an owner's skills: each
   * skill, its latest version (the one a push is compared against), and
   * its repository's name. Skills and versions are read separately, never
   * embedded in one request.
   */
  async loadOwnerSkills(ownerId) {
    const { data, error } = await adminClient()
      .from("skills")
      .select("id, name, github_repository_id, deprecated_at, successor_skill_id, last_tree_sha, price_credits")
      .eq("owner_id", ownerId)
      .overrideTypes<SkillRow[], { merge: false }>();
    if (error) throw new Error(`skills read failed: ${error.code}`);

    const rows = data ?? [];
    const [versions, names] = await Promise.all([
      latestVersions(rows.map((r) => r.id)),
      repositoryNames(rows.map((r) => r.github_repository_id).filter((id): id is number => id !== null)),
    ]);
    return rows.map((row) => {
      const v = versions.get(row.id);
      return toStoredSkill(row, v?.latest ?? null, v?.changeSinceQualifying ?? 0, names);
    });
  },

  /** Every category a skill may take: those with `skill` in their domains. */
  async skillCategorySlugs() {
    const { data, error } = await adminClient()
      .from("categories")
      .select("slug")
      .contains("domains", ["skill"]);
    if (error) throw new Error(`categories read failed: ${error.code}`);
    return new Set((data ?? []).map((c) => c.slug as string));
  },

  /** A fresh skill ID from the database's own generator, for a new skill's folder. */
  async newSkillId() {
    const { data, error } = await adminClient().rpc("new_skill_id");
    if (error) throw new Error(`new_skill_id failed: ${error.code}`);
    return data as string;
  },

  /** Reads one file, such as a previous version's, to diff against. */
  async downloadObject(key) {
    const { data, error } = await adminClient().storage.from(SKILLS_BUCKET).download(key);
    if (error) throw new Error(`skill file download failed: ${error.message}`);
    return new Uint8Array(await data.arrayBuffer());
  },

  /** Writes one file. `upsert: false` means an existing file is never replaced. */
  async uploadObject(key, bytes) {
    const { error } = await adminClient().storage
      .from(SKILLS_BUCKET)
      .upload(key, bytes, { contentType: "application/octet-stream", upsert: false });
    // Already there: the folder is named by the bundle hash, so it holds the
    // same bytes, from a retry or a run that raced this one.
    if (error && !isAlreadyStored(error)) throw new Error(`skill file upload failed: ${error.message}`);
  },

  /** Copies a file inside Storage, without its bytes passing through Varis. */
  async copyObject(fromKey, toKey) {
    const { error } = await adminClient().storage.from(SKILLS_BUCKET).copy(fromKey, toKey);
    if (error && !isAlreadyStored(error)) throw new Error(`skill file copy failed: ${error.message}`);
  },

  /**
   * Hands one skill's result to publish_skill, which writes it in one
   * transaction. Its refusals, such as a skill another repository
   * publishes, come back as results for the report; a version conflict
   * throws, so the whole delivery is retried.
   */
  async publishSkill(request) {
    const { data, error } = await adminClient().rpc("publish_skill", {
      arg_owner_id: request.ownerId,
      arg_user_id: request.publisherUserId,
      arg_skill_id: request.skillId,
      arg_name: request.name,
      arg_expected_version_id: request.expectedVersionId,
      arg_predecessor_skill_id: request.predecessorSkillId,
      arg_source: sourceJson(request),
      arg_listing: { price_credits: request.listing.priceCredits, categories: request.listing.categories },
      arg_version: versionJson(request),
    });

    if (error) return publishRefusal(error, request.name);
    const row = (data as {
      published_version_number: number | null;
      skill_created: boolean;
    }[])[0];
    return { kind: "published", versionNumber: row.published_version_number, created: row.skill_created };
  },

  async deprecateMissingSkills(args) {
    const { data, error } = await adminClient().rpc("deprecate_missing_skills", {
      arg_owner_id: args.ownerId,
      arg_user_id: args.publisherUserId,
      arg_repository_id: args.repositoryId,
      arg_present_names: args.presentNames,
    });
    if (error) throw new Error(`deprecate_missing_skills failed: ${error.code}`);
    return (data ?? []) as string[];
  },

  async requestSkillLink(args) {
    const { error } = await adminClient().rpc("request_skill_link", {
      arg_owner_id: args.ownerId,
      arg_name: args.name,
      arg_delivery_id: args.deliveryId,
    });
    if (error) throw new Error(`request_skill_link failed: ${error.code}`);
  },
};

/**
 * Each skill's latest version and running total, by skill ID; a skill with
 * no version is absent. Two reads: every version's number, tier, and
 * change first, which are small, then the full rows of only the latest
 * ones, so older versions' file lists never load.
 */
async function latestVersions(
  skillIds: string[],
): Promise<Map<string, { latest: VersionRow; changeSinceQualifying: number }>> {
  const result = new Map<string, { latest: VersionRow; changeSinceQualifying: number }>();
  if (skillIds.length === 0) return result;

  // Highest number first, so the first row seen for each skill is its
  // latest. Walking down from there, add up each update's change until a
  // qualifying or overhaul update, or the first version (no tier), which
  // is where the running total last started.
  const { data: history, error: historyError } = await adminClient()
    .from("skill_versions")
    .select("id, skill_id, tier, change_basis_points")
    .in("skill_id", skillIds)
    .order("number", { ascending: false })
    .overrideTypes<
      { id: string; skill_id: string; tier: string | null; change_basis_points: number | null }[],
      { merge: false }
    >();
  if (historyError) throw new Error(`skill_versions read failed: ${historyError.code}`);
  const latestIds = new Map<string, string>();
  const totals = new Map<string, { sum: number; done: boolean }>();
  for (const row of history ?? []) {
    if (!latestIds.has(row.skill_id)) latestIds.set(row.skill_id, row.id);
    const total = totals.get(row.skill_id) ?? { sum: 0, done: false };
    if (!total.done) {
      if (row.tier === null || row.tier === "qualifying" || row.tier === "overhaul") total.done = true;
      else total.sum += row.change_basis_points ?? 0;
    }
    totals.set(row.skill_id, total);
  }
  if (latestIds.size === 0) return result;

  const { data, error } = await adminClient()
    .from("skill_versions")
    .select(
      "id, skill_id, tier, change_basis_points, number, bundle_hash, storage_prefix, files, skill_md_hash, " +
        "github_delivery_id",
    )
    .in("id", [...latestIds.values()])
    .overrideTypes<VersionRow[], { merge: false }>();
  if (error) throw new Error(`skill_versions read failed: ${error.code}`);
  for (const row of data ?? []) {
    result.set(row.skill_id, { latest: row, changeSinceQualifying: totals.get(row.skill_id)?.sum ?? 0 });
  }
  return result;
}

/**
 * Each repository's owner/name, from its latest push: the name lives on
 * pushes, not skills, and can change on GitHub.
 */
async function repositoryNames(repositoryIds: number[]): Promise<Map<number, string>> {
  const names = new Map<number, string>();
  if (repositoryIds.length === 0) return names;
  const { data, error } = await adminClient()
    .from("github_deliveries")
    .select("repository_id, repository_full_name")
    .in("repository_id", [...new Set(repositoryIds)])
    .order("received_at", { ascending: false });
  if (error) throw new Error(`github_deliveries read failed: ${error.code}`);
  // Newest push first, so the first name seen for each repository is its
  // current one; older names, from before a rename on GitHub, are skipped.
  for (const row of data ?? []) {
    if (!names.has(row.repository_id)) names.set(row.repository_id, row.repository_full_name);
  }
  return names;
}

function toStoredSkill(
  row: SkillRow,
  latest: VersionRow | null,
  changeSinceQualifying: number,
  names: Map<number, string>,
): StoredSkill {
  return {
    id: row.id,
    name: row.name,
    githubRepositoryId: row.github_repository_id,
    githubRepositoryFullName: row.github_repository_id === null ? null : names.get(row.github_repository_id) ?? null,
    deprecated: row.deprecated_at !== null,
    hasSuccessor: row.successor_skill_id !== null,
    lastTreeSha: row.last_tree_sha,
    priceCredits: row.price_credits,
    changeSinceQualifying,
    latest: latest
      ? {
        id: latest.id,
        number: latest.number,
        bundleHash: latest.bundle_hash,
        skillMdHash: latest.skill_md_hash,
        githubDeliveryId: latest.github_delivery_id,
        storagePrefix: latest.storage_prefix,
        files: latest.files.map((f) => ({ path: f.path, blobSha: f.blob_sha, size: f.size })),
      }
      : null,
  };
}

function sourceJson(request: PublishRequest): Record<string, unknown> {
  const s = request.source;
  if (!s) return { kind: "upload" };
  return {
    kind: "github",
    repository_id: s.repositoryId,
    delivery_id: s.deliveryId,
    tree_sha: s.treeSha,
    source_path: s.sourcePath,
  };
}

function versionJson(request: PublishRequest): Record<string, unknown> | null {
  const v = request.version;
  if (!v) return null;
  const files: VersionFile[] = request.files.map((f) => ({
    path: f.path,
    blob_sha: f.blobSha,
    size: f.size,
    executable: f.executable,
  }));
  return {
    bundle_hash: v.bundleHash,
    storage_prefix: v.storagePrefix,
    files,
    skill_md_hash: v.skillMdHash,
    description: v.description,
    license_spdx_id: v.licence.spdxId,
    license_file: v.licence.file,
    status: v.status,
    tier: v.tier,
    change_basis_points: v.changeBasisPoints,
  };
}

/** The source rules publish_skill enforces, as results; anything else throws. */
function publishRefusal(
  error: { code: string; message: string; details: string | null },
  name: string,
): PublishResult {
  if (error.code === "40001") throw new SkillVersionConflictError(name);
  switch (error.message) {
    case "skill_link_required":
      return { kind: "link_required" };
    case "skill_linked_elsewhere":
      return { kind: "linked_elsewhere", repository: error.details ?? "another repository" };
    case "skill_linked_to_repository":
      return { kind: "linked_to_repository", repository: error.details ?? "a repository" };
    case "owner_slug_required":
      return { kind: "owner_slug_required" };
    default:
      throw new Error(`publish_skill failed: ${error.code} ${error.message}`);
  }
}

/** Storage's answer for a key that's taken: 400 "Asset Already Exists", or 409 on older versions. */
function isAlreadyStored(error: { message: string }): boolean {
  return /already exists/i.test(error.message);
}
