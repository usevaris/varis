import { beforeEach, describe, expect, it } from "vitest";
import { gitBlobSha, skillMdNameFreeHash } from "./hashes";
import { prepareSkillMd } from "./frontmatter";
import {
  droppedCategoriesNotice,
  type PublishRequest,
  type PublishResult,
  publishSkills,
  type SkillSource,
  type SkillStore,
  type StoredSkill,
  OWNER_SLUG_REQUIRED,
  UNCATEGORISED_NOTICE,
} from "./pipeline";
import type { SourceFile } from "./discover";
import { storageKey, versionStoragePrefix } from "./store";

// A repository's files, by path, as text.
type Repo = Record<string, string>;

const SKILL_MD = (name: string, metadata = '  price: "500"\n  categories: "writing"\n', extra = "") =>
  `---\nname: ${name}\ndescription: Writes release notes.\nlicense: MIT\nmetadata:\n${metadata}---\n\n# ${name}\n${extra}`;

const SCRIPT = "#!/bin/sh\necho 'notes'\n".repeat(20);

class FakeStore implements SkillStore {
  skills: StoredSkill[] = [];
  objects = new Map<string, Uint8Array>();
  copies: [string, string][] = [];
  published: PublishRequest[] = [];
  linkRequests: string[] = [];
  deprecateCalls: string[][] = [];
  deprecated: string[] = [];
  nextResult: PublishResult | null = null;
  ids = 0;

  async loadOwnerSkills() {
    return this.skills;
  }
  async skillCategorySlugs() {
    return new Set(["writing", "productivity"]);
  }
  async newSkillId() {
    return `var_skll_NewSkill${String(++this.ids).padStart(6, "0")}`;
  }
  async uploadObject(key: string, bytes: Uint8Array) {
    this.objects.set(key, bytes);
  }
  async copyObject(fromKey: string, toKey: string) {
    this.copies.push([fromKey, toKey]);
  }
  async downloadObject(key: string) {
    const bytes = this.objects.get(key);
    if (!bytes) throw new Error(`nothing stored at ${key}`);
    return bytes;
  }
  async publishSkill(request: PublishRequest): Promise<PublishResult> {
    this.published.push(request);
    if (this.nextResult) return this.nextResult;
    const existing = this.skills.find((s) => s.name === request.name);
    return {
      kind: "published",
      versionNumber: request.version ? (existing?.latest?.number ?? 0) + 1 : null,
      created: !existing,
    };
  }
  async deprecateMissingSkills(args: { presentNames: string[] }) {
    this.deprecateCalls.push(args.presentNames);
    return this.deprecated;
  }
  async requestSkillLink(args: { name: string; deliveryId: string }) {
    this.linkRequests.push(args.name);
  }
}

let store: FakeStore;
let reads: string[];

beforeEach(() => {
  store = new FakeStore();
  reads = [];
});

function source(repo: Repo, overrides: Partial<SkillSource> = {}): SkillSource {
  const contents = new Map<string, Uint8Array>();
  const files: SourceFile[] = Object.entries(repo).map(([path, text]) => {
    const bytes = Buffer.from(text);
    const blobSha = gitBlobSha(bytes);
    contents.set(blobSha, bytes);
    return { path, blobSha, size: bytes.byteLength, mode: path.endsWith(".sh") ? "100755" : "100644" };
  });
  return {
    kind: "github",
    ownerId: "var_ownr_AAAAAAAAAAAAAA",
    publisherUserId: "u-ada",
    rootName: "skills",
    files,
    folderTreeShas: new Map([["release-notes", "1".repeat(40)], ["changelog", "2".repeat(40)]]),
    readBlob: async (sha) => {
      reads.push(sha);
      return contents.get(sha)!;
    },
    github: {
      repositoryId: 8001,
      repositoryFullName: "ada/skills",
      installationId: 6001,
      deliveryId: "d-1",
      commitSha: "c".repeat(40),
    },
    ...overrides,
  };
}

const REPO: Repo = {
  "release-notes/SKILL.md": SKILL_MD("release-notes"),
  "release-notes/scripts/notes.sh": SCRIPT,
};

/** Git's blob SHA of a SKILL.md as Varis stores it, without its listing. */
function storedSkillMdSha(text: string, name = "release-notes"): string {
  return gitBlobSha(Buffer.from(prepareSkillMd(text, name)));
}

/** A skill as the store holds it after publishing `name` from `src`. */
function storedFrom(src: SkillSource, name: string, overrides: Partial<StoredSkill> = {}): StoredSkill {
  const files = src.files
    .filter((f) => f.path.startsWith(`${name}/`))
    .map((f) => ({ path: f.path.slice(name.length + 1), blobSha: f.blobSha, size: f.size }));
  const skillMd = files.find((f) => f.path === "SKILL.md")!;
  skillMd.blobSha = storedSkillMdSha(SKILL_MD(name), name);
  return {
    id: `var_skll_${name}`,
    name,
    githubRepositoryId: 8001,
    githubRepositoryFullName: "ada/skills",
    deprecated: false,
    hasSuccessor: false,
    lastTreeSha: "0".repeat(40),
    priceCredits: 0,
    changeSinceQualifying: 0,
    latest: {
      id: `var_skvr_${name}`,
      number: 1,
      bundleHash: "x".repeat(64),
      skillMdHash: skillMdNameFreeHash(prepareSkillMd(SKILL_MD(name), name)),
      githubDeliveryId: "d-0",
      storagePrefix: `var_skll_${name}/versions/${"x".repeat(64)}/${name}/`,
      files,
    },
    ...overrides,
  };
}

/** Puts a stored skill's previous version in the bucket, for the update diff. */
function storePrevious(skill: StoredSkill, repo: Repo): void {
  for (const [path, text] of Object.entries(repo)) {
    const relative = path.slice(skill.name.length + 1);
    const stored = relative === "SKILL.md" ? prepareSkillMd(text, skill.name) : text;
    store.objects.set(storageKey(skill.latest!.storagePrefix, relative), Buffer.from(stored));
  }
}

describe("publishSkills", () => {
  it("fails a skill when the owner has no slug yet, saying how to fix it", async () => {
    store.nextResult = { kind: "owner_slug_required" };
    const report = await publishSkills(source(REPO), store);
    expect(report.skills[0].outcome).toEqual({ kind: "failed", problems: [OWNER_SLUG_REQUIRED] });
  });

  it("publishes a new skill's first version under a new ID, storing its files there", async () => {
    const report = await publishSkills(source(REPO), store);

    expect(report.skills).toEqual([{
      name: "release-notes",
      folder: "release-notes",
      outcome: { kind: "published", versionNumber: 1, created: true, replaces: null, status: "approved", reasons: [] },
      notices: [],
    }]);
    const request = store.published[0];
    const prefix = versionStoragePrefix("var_skll_NewSkill000001", request.version!.bundleHash, "release-notes");
    expect(request).toMatchObject({
      skillId: "var_skll_NewSkill000001",
      name: "release-notes",
      expectedVersionId: null,
      predecessorSkillId: null,
      listing: { priceCredits: 50_000, categories: ["writing"], dropped: [] },
      source: { repositoryId: 8001, deliveryId: "d-1", treeSha: "1".repeat(40), sourcePath: "release-notes" },
      version: { storagePrefix: prefix, licence: { spdxId: "MIT", file: null }, tier: null },
    });
    expect([...store.objects.keys()].sort()).toEqual([`${prefix}SKILL.md`, `${prefix}scripts/notes.sh`]);
    expect(store.deprecateCalls).toEqual([["release-notes"]]);
  });

  it("stores SKILL.md without its listing, under the SHA of what's stored", async () => {
    await publishSkills(source(REPO), store);

    const prefix = store.published[0].version!.storagePrefix;
    const stored = Buffer.from(store.objects.get(`${prefix}SKILL.md`)!).toString();
    expect(stored).not.toContain("price");
    expect(stored).not.toContain("categories");
    expect(stored).toContain("name: release-notes");
    expect(store.published[0].files.find((f) => f.path === "SKILL.md")!.blobSha)
      .toBe(storedSkillMdSha(SKILL_MD("release-notes")));
  });

  it("skips a skill whose folder hasn't changed, reading nothing", async () => {
    const src = source(REPO);
    store.skills = [storedFrom(src, "release-notes", { lastTreeSha: "1".repeat(40) })];

    const report = await publishSkills(src, store);

    expect(report.skills[0].outcome).toEqual({ kind: "unchanged" });
    expect(reads).toEqual([]);
    expect(store.published).toEqual([]);
  });

  it("reports a retried push's own work as published", async () => {
    const src = source(REPO);
    const stored = storedFrom(src, "release-notes", { lastTreeSha: "1".repeat(40) });
    stored.latest!.githubDeliveryId = "d-1";
    store.skills = [stored];

    const report = await publishSkills(src, store);
    expect(report.skills[0].outcome).toMatchObject({ kind: "published", versionNumber: 1 });
  });

  it("updates only the listing when only the price or categories changed", async () => {
    const first = new FakeStore();
    await publishSkills(source(REPO), first);

    const repriced = source({
      ...REPO,
      "release-notes/SKILL.md": SKILL_MD("release-notes", '  price: "900"\n  categories: "writing, productivity"\n'),
    });
    store.skills = [storedFrom(repriced, "release-notes")];
    store.skills[0].latest!.bundleHash = first.published[0].version!.bundleHash;

    const report = await publishSkills(repriced, store);

    expect(report.skills[0].outcome).toEqual({ kind: "listing_updated" });
    expect(store.published[0]).toMatchObject({
      skillId: "var_skll_release-notes",
      version: null,
      listing: { priceCredits: 90_000, categories: ["writing", "productivity"] },
    });
    expect(store.objects.size).toBe(0);
    // The stored skill was free; it's $9 now, so buyers are to be told.
    expect(report.skills[0].priceChange).toEqual({ skillId: "var_skll_release-notes", fromCredits: 0, toCredits: 90_000 });
  });

  it("reports no price change when only the categories change", async () => {
    const first = new FakeStore();
    await publishSkills(source(REPO), first);

    const recategorised = source({
      ...REPO,
      "release-notes/SKILL.md": SKILL_MD("release-notes", '  price: "500"\n  categories: "writing, productivity"\n'),
    });
    store.skills = [{ ...storedFrom(recategorised, "release-notes"), priceCredits: 50_000 }];
    store.skills[0].latest!.bundleHash = first.published[0].version!.bundleHash;

    const report = await publishSkills(recategorised, store);
    expect(report.skills[0].outcome).toEqual({ kind: "listing_updated" });
    expect(report.skills[0].priceChange).toBeUndefined();
  });

  it("publishes an update, copying unchanged files from the previous version", async () => {
    const src = source({ ...REPO, "release-notes/SKILL.md": SKILL_MD("release-notes", undefined, "More.\n") });
    const previous = storedFrom(src, "release-notes");
    previous.latest!.files.find((f) => f.path === "SKILL.md")!.blobSha = storedSkillMdSha(SKILL_MD("release-notes"));
    store.skills = [previous];
    storePrevious(previous, { "release-notes/SKILL.md": SKILL_MD("release-notes") });
    const previousKeys = new Set(store.objects.keys());

    const report = await publishSkills(src, store);

    expect(report.skills[0].outcome).toMatchObject({ kind: "published", versionNumber: 2, created: false });
    const request = store.published[0];
    // "More.\n" is 6 bytes added to 549: 1.09%, rounded down to 109.
    const previousBytes = previous.latest!.files.reduce((t, f) => t + f.size, 0);
    expect(request).toMatchObject({
      skillId: "var_skll_release-notes",
      expectedVersionId: "var_skvr_release-notes",
      version: { tier: "free", changeBasisPoints: Math.floor((6 * 10_000) / previousBytes) },
    });
    const prefix = request.version!.storagePrefix;
    expect(store.copies).toEqual([[`${previous.latest!.storagePrefix}scripts/notes.sh`, `${prefix}scripts/notes.sh`]]);
    expect([...store.objects.keys()].filter((k) => !previousKeys.has(k))).toEqual([`${prefix}SKILL.md`]);
  });

  it("charges an update that adds a script as qualifying, without reading unchanged files", async () => {
    const src = source({ ...REPO, "release-notes/scripts/draft.py": "print('draft')\n".repeat(20) });
    const previous = storedFrom(src, "release-notes");
    previous.latest!.files = previous.latest!.files.filter((f) => f.path !== "scripts/draft.py");
    store.skills = [previous];

    await publishSkills(src, store);

    expect(store.published[0].version).toMatchObject({ tier: "qualifying" });
  });

  it("charges the update that takes the running total past 30% as qualifying", async () => {
    const src = source({ ...REPO, "release-notes/SKILL.md": SKILL_MD("release-notes", undefined, "More.\n") });
    const previous = storedFrom(src, "release-notes", { changeSinceQualifying: 2950 });
    previous.latest!.files.find((f) => f.path === "SKILL.md")!.blobSha = storedSkillMdSha(SKILL_MD("release-notes"));
    store.skills = [previous];
    storePrevious(previous, { "release-notes/SKILL.md": SKILL_MD("release-notes") });

    await publishSkills(src, store);

    expect(store.published[0].version).toMatchObject({ tier: "qualifying" });
  });

  it("fails one skill's problems without stopping the others", async () => {
    const report = await publishSkills(
      source({ ...REPO, "changelog/SKILL.md": SKILL_MD("wrong") }),
      store,
    );

    expect(report.skills.map((s) => [s.name, s.outcome.kind])).toEqual([
      ["changelog", "failed"],
      ["release-notes", "published"],
    ]);
    const failed = report.skills[0].outcome;
    expect(failed.kind === "failed" && failed.problems).toEqual([expect.stringContaining("so they match")]);
    expect(store.deprecateCalls[0]).toEqual(["changelog", "release-notes"]);
  });

  it("fails a price that isn't whole cents, never falling back to free", async () => {
    const report = await publishSkills(
      source({ "release-notes/SKILL.md": SKILL_MD("release-notes", '  price: "5.00"\n') }),
      store,
    );
    expect(report.skills[0].outcome).toMatchObject({
      kind: "failed",
      problems: [expect.stringContaining("whole number of cents")],
    });
    expect(store.published).toEqual([]);
  });

  it("publishes a skill with no categories, with a notice", async () => {
    const report = await publishSkills(
      source({ "release-notes/SKILL.md": SKILL_MD("release-notes", "  author: ada\n") }),
      store,
    );
    expect(report.skills[0].notices).toEqual([UNCATEGORISED_NOTICE]);
    expect(store.published[0].listing).toEqual({ priceCredits: 0, categories: [], dropped: [] });
  });

  it("leaves out categories Varis doesn't have, with a notice", async () => {
    const report = await publishSkills(
      source({ "release-notes/SKILL.md": SKILL_MD("release-notes", '  categories: "Writing, Weather"\n') }),
      store,
    );
    expect(report.skills[0].notices).toEqual([droppedCategoriesNotice(["weather"])]);
    expect(store.published[0].listing.categories).toEqual(["writing"]);
  });

  it("fails a skill over the size limits before reading it", async () => {
    const src = source(REPO);
    src.files[1].size = 2_000_000;
    const report = await publishSkills(src, store);
    expect(report.skills[0].outcome).toMatchObject({ kind: "failed", problems: [expect.stringContaining("over 1 MB")] });
    expect(reads).toEqual([]);
  });

  it("fails a skill with a path too long to store", async () => {
    const report = await publishSkills(
      source({ ...REPO, [`release-notes/${"d/".repeat(400)}x.md`]: "deep" }),
      store,
    );
    expect(report.skills[0].outcome).toMatchObject({ kind: "failed", problems: [expect.stringContaining("over 800 characters")] });
  });

  it("asks the owner before a push takes over a dashboard skill (L3)", async () => {
    const src = source(REPO);
    store.skills = [storedFrom(src, "release-notes", { githubRepositoryId: null, githubRepositoryFullName: null })];

    const report = await publishSkills(src, store);

    expect(report.skills[0].outcome).toEqual({ kind: "link_required" });
    expect(store.linkRequests).toEqual(["release-notes"]);
    expect(store.published).toEqual([]);
  });

  it("refuses a skill another repository publishes (N4)", async () => {
    const src = source(REPO);
    store.skills = [storedFrom(src, "release-notes", { githubRepositoryId: 9999, githubRepositoryFullName: "ada/old" })];

    const report = await publishSkills(src, store);
    expect(report.skills[0].outcome).toEqual({ kind: "linked_elsewhere", repository: "ada/old" });
  });

  it("refuses an upload over a skill a repository publishes (L4)", async () => {
    const src = source(REPO, { kind: "upload", github: null, folderTreeShas: null, rootName: "release-notes" });
    store.skills = [storedFrom(src, "release-notes")];

    const report = await publishSkills(src, store);
    expect(report.skills[0].outcome).toEqual({ kind: "linked_to_repository", repository: "ada/skills" });
    expect(store.deprecateCalls).toEqual([]);
  });

  it("makes a renamed skill the successor of the one that left", async () => {
    const before = source(REPO);
    store.skills = [storedFrom(before, "release-notes")];

    const renamed = source({
      "changelog/SKILL.md": SKILL_MD("changelog"),
      "changelog/scripts/notes.sh": SCRIPT,
    });
    store.deprecated = ["release-notes"];
    const report = await publishSkills(renamed, store);

    expect(store.published[0]).toMatchObject({ name: "changelog", predecessorSkillId: "var_skll_release-notes" });
    expect(report.skills[0].outcome).toMatchObject({ kind: "published", replaces: "release-notes" });
    expect(report.deprecated).toEqual(["release-notes"]);
  });

  it("finds a renamed skill's successor even when its price changed too", async () => {
    const before = source(REPO);
    store.skills = [storedFrom(before, "release-notes")];

    await publishSkills(
      source({ "changelog/SKILL.md": SKILL_MD("changelog", '  price: "900"\n'), "changelog/scripts/notes.sh": SCRIPT }),
      store,
    );
    expect(store.published[0].predecessorSkillId).toBe("var_skll_release-notes");
  });

  it("makes a re-added skill the successor of a deprecated one, from any source", async () => {
    const before = source(REPO);
    store.skills = [storedFrom(before, "release-notes", { deprecated: true, githubRepositoryId: 1234 })];

    const readded = source(
      { "SKILL.md": SKILL_MD("changelog"), "scripts/notes.sh": SCRIPT },
      { kind: "upload", github: null, folderTreeShas: null, rootName: "changelog" },
    );
    await publishSkills(readded, store);
    expect(store.published[0]).toMatchObject({ name: "changelog", predecessorSkillId: "var_skll_release-notes" });
  });

  it("finds no successor below 70% in common", async () => {
    const before = source(REPO);
    store.skills = [storedFrom(before, "release-notes")];

    await publishSkills(
      source({ "changelog/SKILL.md": SKILL_MD("changelog"), "changelog/scripts/other.sh": "different\n".repeat(80) }),
      store,
    );
    expect(store.published[0].predecessorSkillId).toBeNull();
  });

  it("refuses content that doesn't match its blob SHA", async () => {
    const src = source(REPO);
    const real = src.readBlob;
    src.readBlob = async (sha) => (sha === src.files[1].blobSha ? Buffer.from("tampered") : real(sha));
    await expect(publishSkills(src, store)).rejects.toThrow("didn't match its blob SHA");
  });

  it("reports nested skills as failed", async () => {
    const report = await publishSkills(
      source({ "a/SKILL.md": SKILL_MD("a"), "a/b/SKILL.md": SKILL_MD("b") }),
      store,
    );
    expect(report.skills.map((s) => [s.name, s.outcome.kind])).toEqual([["a", "failed"], ["b", "failed"]]);
  });
});
