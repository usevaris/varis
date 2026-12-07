import { bundleChange } from "./diff";
import {
  type BundleFile,
  bundleHash,
  gitBlobSha,
  isOutsideBundle,
  skillMdNameFreeHash,
} from "./hashes";
import {
  type DiscoveredSkill,
  discoverSkills,
  type SourceFile,
} from "./discover";
import { resolveLicence, type SkillLicence } from "./license";
import {
  parseSkillMd,
  prepareSkillMd,
} from "./frontmatter";
import {
  type Listing,
  MAX_BUNDLE_BYTES,
  MAX_FILE_BYTES,
  MAX_FILES,
  MAX_PATH_LENGTH,
  readListing,
} from "./listing";
import { storageKey, versionStoragePrefix } from "./store";
import {
  changeBasisPoints,
  classifyUpdateTier,
  type FileFingerprint,
  similarity,
  SUCCESSOR_SIMILARITY,
  type UpdateTier,
} from "./updates";
import {
  validateSkillVersion,
  type ValidationVerdict,
} from "./validate-version";

// Publishing the skills in a set of files: a push's commit or an uploaded
// folder. Source-agnostic: GitHub (lib/github/skill-source.ts) and uploads
// (Phase 13b) each describe their files as a SkillSource, and the same rules
// apply to both.
//
// FOR EACH SKILL FOLDER (discover.ts)
//   1. Source rules first, before reading a byte: a push can't update a
//      skill published from the dashboard without approval (L3), or one
//      another repository publishes (N4); an upload can't update one a
//      repository publishes (L4).
//   2. GitHub only: if the folder's tree SHA is the one it last published
//      with, nothing changed. Skip it.
//   3. Check the size limits, SKILL.md's frontmatter, its listing (price and
//      categories in `metadata`), and the licence. Any problem fails this
//      skill only. The listing keys come out of SKILL.md before anything is
//      hashed or stored.
//   4. If the bundle hash matches the latest version's, only the listing can
//      have changed: update it, no version. Otherwise validate, measure the
//      change against the latest version and decide its tier (diff.ts,
//      updates.ts), store the files in the skills bucket (store.ts), and
//      publish a new version.
//
// THEN
//   - A new skill that shares 70% of its bytes with one that just left the
//     repository, or one deprecated earlier, is its successor (renames and
//     re-adds). Installs follow it.
//   - GitHub only: the repository's skills missing from the commit are
//     deprecated.
//
// The database (SkillStore) enforces the source rules and the version order
// again, so a race can't slip past what this decided.

/** Where the files come from, as the pipeline needs it. */
export type SkillSource = {
  kind: "github" | "upload";
  ownerId: string;
  /** The member publishing: the push's verified sender, or the session's user. */
  publisherUserId: string;
  /** Names a skill whose SKILL.md is at the top: the repository or uploaded folder. */
  rootName: string;
  files: SourceFile[];
  /** GitHub only: each folder's tree SHA, by path; '' for the root. */
  folderTreeShas: ReadonlyMap<string, string> | null;
  /** A file's bytes, by blob SHA. */
  readBlob: (blobSha: string) => Promise<Uint8Array>;
  github: {
    repositoryId: number;
    repositoryFullName: string;
    installationId: number;
    deliveryId: string;
    commitSha: string;
  } | null;
};

/** An owner's skill as the database holds it. */
export type StoredSkill = {
  id: string;
  name: string;
  githubRepositoryId: number | null;
  githubRepositoryFullName: string | null;
  deprecated: boolean;
  hasSuccessor: boolean;
  lastTreeSha: string | null;
  /** The install price now, in credits, to tell when a push changes it. */
  priceCredits: number;
  /**
   * The change, in basis points, summed over the versions since the last
   * qualifying or overhaul update (or since the first version), for the
   * running total.
   */
  changeSinceQualifying: number;
  latest: {
    id: string;
    number: number;
    bundleHash: string;
    skillMdHash: string;
    githubDeliveryId: string | null;
    /** Its folder in the skills bucket. */
    storagePrefix: string;
    files: { path: string; blobSha: string; size: number }[];
  } | null;
};

export type VersionDraft = {
  bundleHash: string;
  storagePrefix: string;
  skillMdHash: string;
  description: string;
  licence: SkillLicence;
  status: ValidationVerdict["status"];
  /** Null, with changeBasisPoints, for a skill's first version. */
  tier: UpdateTier | null;
  changeBasisPoints: number | null;
};

/** Where a GitHub version came from, for its row. */
export type GithubOrigin = NonNullable<SkillSource["github"]> & {
  treeSha: string | null;
  /** The skill's folder in the repository; '' for the root. */
  sourcePath: string;
};

export type PublishRequest = {
  ownerId: string;
  publisherUserId: string;
  /** The existing skill's ID, or a new one its files were stored under. */
  skillId: string;
  name: string;
  expectedVersionId: string | null;
  predecessorSkillId: string | null;
  /** Null for an upload. */
  source: GithubOrigin | null;
  listing: Listing;
  version: VersionDraft | null;
  files: BundleFile[];
};

export type PublishResult =
  | { kind: "published"; versionNumber: number | null; created: boolean }
  | { kind: "link_required" }
  | { kind: "linked_elsewhere"; repository: string }
  | { kind: "linked_to_repository"; repository: string }
  | { kind: "owner_slug_required" };

/** The database and Storage, as the pipeline uses them (lib/skills/publishing/store.ts). */
export interface SkillStore {
  loadOwnerSkills(ownerId: string): Promise<StoredSkill[]>;
  skillCategorySlugs(): Promise<Set<string>>;
  /** An ID for a skill about to be created. */
  newSkillId(): Promise<string>;
  /** Writes an object to the skills bucket. One already there is left as it is. */
  uploadObject(key: string, bytes: Uint8Array): Promise<void>;
  /** Copies an object within the bucket. A destination already there is left as it is. */
  copyObject(fromKey: string, toKey: string): Promise<void>;
  /** Reads an object from the bucket, such as a previous version's file to diff. */
  downloadObject(key: string): Promise<Uint8Array>;
  /** Throws SkillVersionConflictError (store.ts) when another run published first. */
  publishSkill(request: PublishRequest): Promise<PublishResult>;
  deprecateMissingSkills(args: {
    ownerId: string;
    publisherUserId: string;
    repositoryId: number;
    presentNames: string[];
  }): Promise<string[]>;
  /** Asks the owner to let the push's repository take over a dashboard skill. */
  requestSkillLink(
    args: { ownerId: string; name: string; deliveryId: string },
  ): Promise<void>;
}

export type SkillOutcome =
  | {
    kind: "published";
    versionNumber: number;
    created: boolean;
    /** The skill this one replaces, by rename or re-add. */
    replaces: string | null;
    status: ValidationVerdict["status"];
    reasons: string[];
  }
  | { kind: "listing_updated" }
  | { kind: "unchanged" }
  | { kind: "failed"; problems: string[] }
  | { kind: "link_required" }
  | { kind: "linked_elsewhere"; repository: string }
  | { kind: "linked_to_repository"; repository: string };

export type SkillReport = {
  name: string;
  folder: string;
  outcome: SkillOutcome;
  /** Things the creator should know that didn't stop the skill. */
  notices: string[];
  /**
   * Set when this run changed an existing skill's price, so the people whose
   * agents have it can be told (price-notices.ts). A new skill has no buyers
   * to tell.
   */
  priceChange?: PriceChange;
};

export type PriceChange = { skillId: string; fromCredits: number; toCredits: number };

export type PipelineReport = {
  skills: SkillReport[];
  /** Skills that left the repository in this push. */
  deprecated: string[];
  /** About the files as a whole, such as a skill.md that's never read. */
  warnings: string[];
};

export const UNCATEGORISED_NOTICE =
  "Listed with no category, so agents searching by category won't find it. Add `categories` to the frontmatter's `metadata`, such as `categories: \"writing, productivity\"`.";

export const OWNER_SLUG_REQUIRED =
  "Your workspace needs a handle before it publishes. Skills are installed as handle/name. Pick a handle from the Varis dashboard, then push again.";

/** The notice for category names Varis doesn't have. */
export function droppedCategoriesNotice(names: string[]): string {
  return `Left out ${names.map((n) => `\`${n}\``).join(", ")}: ${
    names.length === 1
      ? "it isn't a recognised skill category"
      : "they aren't recognised skill categories"
  }.`;
}

/** Files read or written at once. */
const FILE_CONCURRENCY = 4;

type Plan = {
  skill: DiscoveredSkill;
  /** The existing skill's ID, or a new one for a skill being created. */
  skillId: string;
  existing: StoredSkill | undefined;
  treeSha: string | null;
  listing: Listing;
  version: VersionDraft | null;
  verdictReasons: string[];
  files: BundleFile[];
  /** Bytes Varis changed, by path: SKILL.md without its listing keys. */
  rewritten: Map<string, Uint8Array>;
  fingerprint: FileFingerprint[];
  predecessor: StoredSkill | null;
  notices: string[];
};

/** Publishes every skill in `source`, and reports what happened to each. */
export async function publishSkills(
  source: SkillSource,
  store: SkillStore,
): Promise<PipelineReport> {
  // Set up. Find the skill folders in the files (no file is read yet), and
  // load the owner's existing skills once, by name, to compare against.
  // `blobs` reads each file at most once, however many steps ask for it.
  // The skill categories are loaded only when the first skill needs them,
  // then reused.
  const discovery = discoverSkills(source.files, source.rootName);
  const existing = new Map(
    (await store.loadOwnerSkills(source.ownerId)).map((s) => [s.name, s]),
  );
  const blobs = blobReader(source.readBlob);
  let categories: Promise<Set<string>> | null = null;
  const skillCategories = () => (categories ??= store.skillCategorySlugs());

  // Skills that failed discovery, by nesting, go straight into the report.
  const reports: SkillReport[] = discovery.failed.map((f) => ({
    name: f.name,
    folder: f.folder,
    outcome: { kind: "failed", problems: [f.problem] },
    notices: [],
  }));

  // Plan each skill without writing anything: it either ends here with a
  // report (unchanged, refused, or failed) or becomes a plan to publish.
  // Planning everything first lets rename detection, below, see all the
  // new skills at once.
  const plans: Plan[] = [];
  for (const skill of discovery.skills) {
    const step = await planSkill(
      skill,
      existing.get(skill.name),
      source,
      store,
      blobs,
      skillCategories,
    );
    if ("report" in step) reports.push(step.report);
    else plans.push(step.plan);
  }

  // Every skill folder in this push, failed ones included: a skill that
  // failed is still in the repository, so it mustn't be deprecated. Match
  // new skills to skills that disappeared, for renames and re-adds.
  const presentNames = [...discovery.skills, ...discovery.failed].map((s) =>
    s.name
  );
  assignPredecessors(
    plans,
    [...existing.values()],
    source,
    new Set(presentNames),
  );

  // Carry out each plan: store its files, then write it to the database.
  for (const plan of plans) {
    reports.push(await executePlan(plan, source, store, blobs));
  }

  // GitHub only: this repository's skills that are no longer in it are
  // deprecated. An upload holds only what was uploaded, so it deprecates
  // nothing.
  const deprecated = source.github
    ? await store.deprecateMissingSkills({
      ownerId: source.ownerId,
      publisherUserId: source.publisherUserId,
      repositoryId: source.github.repositoryId,
      presentNames,
    })
    : [];

  // Report in folder order, the order the creator sees in their repository.
  reports.sort((
    a,
    b,
  ) => (a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0));
  return { skills: reports, deprecated, warnings: discovery.warnings };
}

/** Steps 1 to 4 for one folder: a report now, or a plan to publish. */
async function planSkill(
  skill: DiscoveredSkill,
  existing: StoredSkill | undefined,
  source: SkillSource,
  store: SkillStore,
  blobs: BlobReader,
  skillCategories: () => Promise<Set<string>>,
): Promise<{ report: SkillReport } | { plan: Plan }> {
  // A shorthand for ending this skill's planning with a result.
  const report = (outcome: SkillOutcome, notices: string[] = []) => ({
    report: { name: skill.name, folder: skill.folder, outcome, notices },
  });

  // 1. Source rules. May this repository, or this upload, update this skill
  //    at all? Checked first, because it needs no file. A push meeting a
  //    dashboard skill also asks the owner to approve the link.
  const conflict = sourceConflict(existing, source);
  if (conflict) {
    if (conflict.kind === "link_required") {
      await requestLink(skill.name, source, store);
    }
    return report(conflict);
  }

  // 2. Nothing changed? Git gives every folder a tree SHA that changes
  //    whenever anything inside it does. If this folder's matches the one
  //    stored when the skill last published from this repository, the skill
  //    is untouched: stop, without reading a file. This is the usual case,
  //    a push that changed some other skill or no skill at all.
  const treeSha = source.folderTreeShas?.get(skill.folder) ?? null;
  if (
    source.github && existing && !existing.deprecated && existing.latest &&
    treeSha &&
    existing.githubRepositoryId === source.github.repositoryId &&
    existing.lastTreeSha === treeSha
  ) {
    // A retry of the push that published it reports what it did.
    return existing.latest.githubDeliveryId === source.github.deliveryId
      ? report({
        kind: "published",
        versionNumber: existing.latest.number,
        created: existing.latest.number === 1,
        replaces: null,
        status: "approved",
        reasons: [],
      })
      : report({ kind: "unchanged" });
  }

  // 3. Check it.
  //
  //    First, the bundle: the folder's files that agents will receive. A
  //    creator's own VARIS.md is left out (Varis writes its own), and so is
  //    a symbolic link, which points outside the skill. Mode 100755 marks
  //    an executable script, which must stay executable for agents.
  const notices: string[] = [];
  const files: BundleFile[] = [];
  for (const f of skill.files) {
    if (isOutsideBundle(f.path)) continue;
    if (f.mode === "120000") {
      notices.push(
        `\`${f.path}\` is a symbolic link, which a skill can't hold, so it's left out.`,
      );
      continue;
    }
    files.push({
      path: f.path,
      blobSha: f.blobSha,
      size: f.size,
      executable: f.mode === "100755",
    });
  }

  //    Then the size limits. The file list already gives every size, so a
  //    skill that's too big fails here, before anything is downloaded.
  const limitProblems = checkLimits(files);
  if (limitProblems.length > 0) {
    return report({ kind: "failed", problems: limitProblems }, notices);
  }

  //    Then SKILL.md, the one file read: download it, and refuse it if it
  //    isn't text.
  const skillMd = files.find((f) => f.path === "SKILL.md");
  if (!skillMd) {
    return report({
      kind: "failed",
      problems: ["`SKILL.md` must be a regular file, not a link."],
    }, notices);
  }
  const text = await blobs.text(skillMd.blobSha);
  if (text === null) {
    return report({
      kind: "failed",
      problems: ["`SKILL.md` isn't UTF-8 text."],
    }, notices);
  }

  //    Then what SKILL.md declares: its frontmatter, the listing in its
  //    metadata, and its licence. Each later check needs the frontmatter,
  //    so it runs only once that parsed. Every problem found is collected,
  //    so the creator sees them all in one check run.
  const problems: string[] = [];
  const parsed = parseSkillMd(text, skill.name);
  if (!parsed.ok) problems.push(...parsed.problems);

  const listing = parsed.ok
    ? readListing(parsed.frontmatter.fields.metadata, await skillCategories())
    : null;
  if (listing && !listing.ok) problems.push(...listing.problems);

  const licence = parsed.ok
    ? resolveLicence(parsed.frontmatter.license, files.map((f) => f.path))
    : null;
  if (licence && !licence.ok) problems.push(licence.problem);

  if (problems.length > 0 || !parsed.ok || !listing?.ok || !licence?.ok) {
    return report({ kind: "failed", problems }, notices);
  }

  //    It passed. Note what the creator should know but that doesn't stop
  //    the skill: a deprecated licence identifier, categories Varis doesn't
  //    have, or no category at all.
  notices.push(...licence.warnings);
  if (listing.listing.dropped.length > 0) {
    notices.push(droppedCategoriesNotice(listing.listing.dropped));
  }
  if (listing.listing.categories.length === 0) {
    notices.push(UNCATEGORISED_NOTICE);
  }

  //    Take `price` and `categories` out of SKILL.md. If that changed the
  //    file, keep the new bytes in `rewritten`, for upload, and give
  //    SKILL.md the blob SHA and size of the new bytes, so the bundle hash
  //    below describes the file as stored, not as pushed.
  const rewritten = new Map<string, Uint8Array>();
  const storedText = prepareSkillMd(text, parsed.frontmatter.name);
  if (storedText !== text) {
    const bytes = new TextEncoder().encode(storedText);
    rewritten.set("SKILL.md", bytes);
    Object.assign(skillMd, {
      blobSha: gitBlobSha(bytes),
      size: bytes.byteLength,
    });
  }

  // 4. A new version, or only a new listing?
  //
  //    The bundle hash fingerprints the whole skill from its file list. The
  //    name-free SKILL.md hash and `fingerprint` (each file's content and
  //    size) are for rename detection later.
  const hash = bundleHash(files);
  const skillMdHash = skillMdNameFreeHash(storedText);
  const fingerprint = files.map((f) => ({
    hash: f.path === "SKILL.md" ? skillMdHash : f.blobSha,
    size: f.size,
  }));

  //    A new skill needs its ID now: its files go in a folder named after
  //    it, before the database has a row for it.
  //
  //    Same hash as the latest version: the content is unchanged, so only
  //    the price or categories can have changed. `version` stays null, and
  //    only the listing is written. A different hash: validate the new
  //    content, decide its update tier (a first version has none), and plan
  //    a new version in the folder named by its hash.
  let version: VersionDraft | null = null;
  let verdictReasons: string[] = [];
  const skillId = existing?.id ?? (await store.newSkillId());
  if (existing?.latest?.bundleHash !== hash) {
    const verdict = await validateSkillVersion({
      ownerId: source.ownerId,
      skillName: skill.name,
      files: files.map((f) => ({ path: f.path, size: f.size })),
      readText: async (path) => {
        if (path === "SKILL.md") return storedText;
        const file = files.find((f) => f.path === path);
        return (file && (await blobs.text(file.blobSha))) ?? "";
      },
    });
    verdictReasons = verdict.reasons;
    const update = existing?.latest
      ? await classifyUpdate(
        existing,
        existing.latest,
        files,
        rewritten,
        store,
        blobs,
      )
      : null;
    version = {
      bundleHash: hash,
      storagePrefix: versionStoragePrefix(skillId, hash, skill.name),
      skillMdHash,
      description: parsed.frontmatter.description,
      licence: licence.licence,
      status: verdict.status,
      tier: update?.tier ?? null,
      changeBasisPoints: update?.change ?? null,
    };
  }

  return {
    plan: {
      skill,
      skillId,
      existing,
      treeSha,
      listing: listing.listing,
      version,
      verdictReasons,
      files,
      rewritten,
      fingerprint,
      predecessor: null,
      notices,
    },
  };
}

/**
 * An update's change against the skill's latest version, in basis points,
 * and the tier that gives it. Only files whose content changed at the same
 * path are read: the new ones from the source (or `rewritten`), the old
 * ones from the latest version's folder in the bucket. Both SKILL.md files
 * are as stored, without the listing keys.
 */
async function classifyUpdate(
  existing: StoredSkill,
  previous: NonNullable<StoredSkill["latest"]>,
  files: BundleFile[],
  rewritten: Map<string, Uint8Array>,
  store: SkillStore,
  blobs: BlobReader,
): Promise<{ tier: UpdateTier; change: number }> {
  // Read each file at most once: the diff and the heading check both want
  // SKILL.md.
  const reads = new Map<string, Promise<Uint8Array>>();
  const read = (
    side: "before" | "after",
    file: { path: string; blobSha: string },
  ) => {
    const key = `${side}:${file.path}`;
    let pending = reads.get(key);
    if (!pending) {
      pending = side === "before"
        ? store.downloadObject(storageKey(previous.storagePrefix, file.path))
        : Promise.resolve(
          rewritten.get(file.path) ?? blobs.bytes(file.blobSha),
        );
      reads.set(key, pending);
    }
    return pending;
  };

  const byteChange = await bundleChange(previous.files, files, read);
  const previousBytes = previous.files.reduce((total, f) => total + f.size, 0);
  const change = changeBasisPoints(byteChange, previousBytes);

  // SKILL.md, before and after, for the new-heading rule. Unchanged
  // content has no new heading, so it isn't read.
  const oldSkillMd = previous.files.find((f) => f.path === "SKILL.md");
  const newSkillMd = files.find((f) => f.path === "SKILL.md")!;
  const sameSkillMd = oldSkillMd?.blobSha === newSkillMd.blobSha;
  const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  const afterSkillMd = decode(await read("after", newSkillMd));
  const beforeSkillMd = sameSkillMd
    ? afterSkillMd
    : oldSkillMd
    ? decode(await read("before", oldSkillMd))
    : "";

  const tier = classifyUpdateTier({
    before: previous.files,
    after: files,
    beforeSkillMd,
    afterSkillMd,
    change,
    changeSinceQualifying: existing.changeSinceQualifying,
  });
  return { tier, change };
}

/** Why this source may not publish this skill, before reading anything. */
function sourceConflict(
  stored: StoredSkill | undefined,
  source: SkillSource,
): SkillOutcome | null {
  // A skill the owner doesn't have yet: anyone may create it.
  if (!stored) return null;

  // A push. Refused if the skill is on the dashboard (it needs the owner's
  // approval), or if another repository still publishes it. A deprecated
  // skill left its repository, so this one may take it over.
  if (source.github) {
    if (stored.githubRepositoryId === null) return { kind: "link_required" };
    if (
      stored.githubRepositoryId !== source.github.repositoryId &&
      !stored.deprecated
    ) {
      return {
        kind: "linked_elsewhere",
        repository: stored.githubRepositoryFullName ?? "another repository",
      };
    }
    return null;
  }

  // An upload. Refused while a repository publishes the skill.
  if (stored.githubRepositoryId !== null) {
    return {
      kind: "linked_to_repository",
      repository: stored.githubRepositoryFullName ?? "a repository",
    };
  }
  return null;
}

async function requestLink(
  name: string,
  source: SkillSource,
  store: SkillStore,
): Promise<void> {
  if (!source.github) return;
  await store.requestSkillLink({
    ownerId: source.ownerId,
    name,
    deliveryId: source.github.deliveryId,
  });
}

function checkLimits(files: BundleFile[]): string[] {
  const problems: string[] = [];
  if (files.length > MAX_FILES) {
    problems.push(
      `The skill has ${files.length} files. The limit is ${MAX_FILES}.`,
    );
  }
  for (const f of files) {
    if (f.size > MAX_FILE_BYTES) {
      problems.push(`\`${f.path}\` is over 1 MB, the limit for one file.`);
    }
    if (f.path.length > MAX_PATH_LENGTH) {
      problems.push(
        `\`${
          f.path.slice(0, 40)
        }…\` has a path over ${MAX_PATH_LENGTH} characters.`,
      );
    }
  }
  const total = files.reduce((sum, f) => sum + f.size, 0);
  if (total > MAX_BUNDLE_BYTES) {
    problems.push(
      "The skill's files add up to over 5 MB, the limit for a skill.",
    );
  }
  return problems;
}

/**
 * Pairs each new skill with the skill it replaces, if any: one that left the
 * repository in this push (a rename), or one deprecated earlier without a
 * successor (a re-add). The closest pairs win, each skill used once.
 */
function assignPredecessors(
  plans: Plan[],
  stored: StoredSkill[],
  source: SkillSource,
  presentNames: Set<string>,
): void {
  // Who could have been replaced: skills not in this push, without a
  // successor already, that either left this repository just now (a rename)
  // or were deprecated before (a re-add).
  const candidates = stored.filter((s) =>
    s.latest && !presentNames.has(s.name) && !s.hasSuccessor && (
      s.deprecated ||
      (source.github !== null &&
        s.githubRepositoryId === source.github.repositoryId)
    )
  );
  // Score every brand-new skill against every candidate, comparing file
  // contents and sizes from the stored file list, so nothing is downloaded.
  // SKILL.md is compared by its name-free hash, because a rename always
  // changes its name line. Keep only pairs that share 70% or more.
  const pairs: { plan: Plan; old: StoredSkill; score: number }[] = [];
  for (const plan of plans.filter((p) => !p.existing)) {
    for (const old of candidates) {
      const oldPrint = old.latest!.files.map((f) => ({
        hash: f.path === "SKILL.md" ? old.latest!.skillMdHash : f.blobSha,
        size: f.size,
      }));
      const score = similarity(plan.fingerprint, oldPrint);
      if (score >= SUCCESSOR_SIMILARITY) pairs.push({ plan, old, score });
    }
  }

  // Best pairs first: each new skill gets at most one predecessor, and each
  // old skill at most one successor.
  const taken = new Set<string>();
  for (const { plan, old } of pairs.sort((a, b) => b.score - a.score)) {
    if (plan.predecessor || taken.has(old.id)) continue;
    plan.predecessor = old;
    taken.add(old.id);
  }
}

/** Stores the plan's new files, then publishes it. */
async function executePlan(
  plan: Plan,
  source: SkillSource,
  store: SkillStore,
  blobs: BlobReader,
): Promise<SkillReport> {
  // A new version's files go to Storage first, so the database never points
  // at a folder that isn't complete. A listing-only change stores nothing.
  if (plan.version) await storeVersionFiles(plan, store, blobs);

  // Write it. `expectedVersionId` is the version this plan was compared
  // with: if another run published since, the database refuses, and the
  // whole push is retried against the newer state.
  const result = await store.publishSkill({
    ownerId: source.ownerId,
    publisherUserId: source.publisherUserId,
    skillId: plan.skillId,
    name: plan.skill.name,
    expectedVersionId: plan.existing?.latest?.id ?? null,
    predecessorSkillId: plan.predecessor?.id ?? null,
    source: source.github
      ? {
        ...source.github,
        treeSha: plan.treeSha,
        sourcePath: plan.skill.folder,
      }
      : null,
    listing: plan.listing,
    version: plan.version,
    files: plan.files,
  });

  // Turn the database's answer into this skill's report. It can still
  // refuse on source rules, if another run linked the skill meanwhile.
  const base = {
    name: plan.skill.name,
    folder: plan.skill.folder,
    notices: plan.notices,
  };
  if (result.kind === "link_required") {
    await requestLink(plan.skill.name, source, store);
    return { ...base, outcome: result };
  }
  if (result.kind === "owner_slug_required") {
    return {
      ...base,
      outcome: { kind: "failed", problems: [OWNER_SLUG_REQUIRED] },
    };
  }
  if (result.kind !== "published") return { ...base, outcome: result };

  // Published, so the listing is in. A price that differs from the one the
  // skill had is a price change.
  const priceChange = plan.existing && plan.existing.priceCredits !== plan.listing.priceCredits
    ? { skillId: plan.skillId, fromCredits: plan.existing.priceCredits, toCredits: plan.listing.priceCredits }
    : undefined;
  const published = priceChange ? { ...base, priceChange } : base;

  if (result.versionNumber === null) {
    return { ...published, outcome: { kind: "listing_updated" } };
  }
  return {
    ...published,
    outcome: {
      kind: "published",
      versionNumber: result.versionNumber,
      created: result.created,
      replaces: plan.predecessor?.name ?? null,
      status: plan.version!.status,
      reasons: plan.verdictReasons,
    },
  };
}

/**
 * Puts the version's files in its folder in the skills bucket. A file the
 * previous version already holds, by content, is copied inside Storage
 * rather than read from the source again. Anything else is read, checked
 * against its blob SHA, and uploaded. Safe to repeat: the folder is named
 * by the bundle hash, so a retry writes the same bytes to the same keys.
 */
async function storeVersionFiles(
  plan: Plan,
  store: SkillStore,
  blobs: BlobReader,
): Promise<void> {
  // Index the previous version's files by content, so a file with the same
  // content can be found whatever path it had.
  const prefix = plan.version!.storagePrefix;
  const previous = plan.existing?.latest ?? null;
  const previousPathBySha = new Map(
    previous?.files.map((f) => [f.blobSha, f.path]) ?? [],
  );

  // Handle up to FILE_CONCURRENCY files at a time.
  await forEachLimited(plan.files, FILE_CONCURRENCY, async (file) => {
    const key = storageKey(prefix, file.path);
    // Unchanged since the previous version: copy it within Storage, which
    // is faster than downloading it from GitHub again.
    const copyFrom = previousPathBySha.get(file.blobSha);
    if (previous && copyFrom !== undefined) {
      await store.copyObject(storageKey(previous.storagePrefix, copyFrom), key);
      return;
    }

    // New or changed: use the rewritten SKILL.md if this is it, otherwise
    // download the file. Before uploading, check its bytes hash to the blob
    // SHA the file list promised, so a corrupted download never becomes a
    // version.
    const bytes = plan.rewritten.get(file.path) ??
      (await blobs.bytes(file.blobSha));
    if (file.blobSha.length === 40 && gitBlobSha(bytes) !== file.blobSha) {
      throw new Error(`${file.path} didn't match its blob SHA`);
    }
    await store.uploadObject(key, bytes);
  });
}

type BlobReader = {
  bytes(sha: string): Promise<Uint8Array>;
  /** UTF-8 text, or null when the bytes aren't valid UTF-8. */
  text(sha: string): Promise<string | null>;
};

/** Reads each blob once, however often it's asked for. */
function blobReader(read: (sha: string) => Promise<Uint8Array>): BlobReader {
  // Remember each download by its SHA. It stores the pending download, not
  // the finished bytes, so two steps asking at the same moment share one
  // download rather than starting two.
  const cache = new Map<string, Promise<Uint8Array>>();
  const bytes = (sha: string) => {
    let pending = cache.get(sha);
    if (!pending) {
      pending = read(sha);
      cache.set(sha, pending);
    }
    return pending;
  };
  return {
    bytes,
    async text(sha) {
      // Read first, so a failed read throws rather than passing for bad text.
      const content = await bytes(sha);
      try {
        return new TextDecoder("utf-8", { fatal: true }).decode(content);
      } catch {
        return null;
      }
    },
  };
}

/**
 * Runs `work` on every item, at most `limit` at a time. Starts `limit`
 * workers; each takes the next unclaimed item, works on it, and takes
 * another, until none are left. Fails as soon as any item fails.
 */
async function forEachLimited<T>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) await work(items[next++]);
    },
  );
  await Promise.all(workers);
}
