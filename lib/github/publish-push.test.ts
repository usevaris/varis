import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishRequest, SkillStore } from "@/lib/skills/publishing/pipeline";
import { gitBlobSha } from "@/lib/skills/publishing/hashes";

// A repository on GitHub: its branch head, tree, and blobs.
const gh = vi.hoisted(() => ({
  head: "",
  truncated: false,
  blobs: new Map<string, Uint8Array>(),
  entries: [] as { path: string; type: string; mode: string; sha: string; size?: number }[],
}));

vi.mock("@/lib/skills/publishing/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/skills/publishing/store")>()),
  supabaseSkillStore: {},
}));
vi.mock("@/lib/skills/publishing/price-notices", () => ({ notifyPriceChanges: async () => {} }));
vi.mock("./repository", () => ({
  branchHead: async () => gh.head,
  readCommitTree: async () => ({ sha: "f".repeat(40), entries: gh.entries, truncated: gh.truncated }),
  readBlob: async (_token: string, _repo: string, sha: string) => gh.blobs.get(sha)!,
}));

import { publishPush } from "./publish-push";
import { githubSkillSource } from "./skill-source";

const HEAD = "a".repeat(40);

function addFile(path: string, text: string, mode = "100644") {
  const bytes = Buffer.from(text);
  const sha = gitBlobSha(bytes);
  gh.blobs.set(sha, bytes);
  gh.entries.push({ path, type: "blob", mode, sha, size: bytes.byteLength });
}

let published: PublishRequest[];
const store: SkillStore = {
  loadOwnerSkills: async () => [],
  skillCategorySlugs: async () => new Set(["writing"]),
  newSkillId: async () => "var_skll_NewSkill000001",
  uploadObject: async () => {},
  copyObject: async () => {},
  downloadObject: async () => new Uint8Array(),
  publishSkill: async (request) => {
    published.push(request);
    return { kind: "published", versionNumber: 1, created: true };
  },
  deprecateMissingSkills: async () => [],
  requestSkillLink: async () => {},
};

const PUSH = {
  token: "ghs_test",
  deliveryId: "d-1",
  installationId: 5001,
  ownerId: "var_ownr_AAAAAAAAAAAAAA",
  publisherUserId: "u-ada",
  repositoryId: 7001,
  repositoryFullName: "ada/Skills",
  headSha: HEAD,
  ref: "refs/heads/main",
};

beforeEach(() => {
  gh.head = HEAD;
  gh.truncated = false;
  gh.blobs.clear();
  gh.entries = [{ path: "notes", type: "tree", mode: "040000", sha: "1".repeat(40) }];
  published = [];
});

describe("publishPush", () => {
  it("publishes a commit that is the branch's head", async () => {
    addFile("notes/SKILL.md", '---\nname: notes\ndescription: Takes notes.\nmetadata:\n  price: "100"\n  categories: writing\n---\n');

    const result = await publishPush(PUSH, store);

    expect(result.check).toMatchObject({ conclusion: "success", title: "Published 1 skill" });
    expect(result.emailParagraphs).toBeNull();
    expect(published[0]).toMatchObject({
      name: "notes",
      source: { repositoryId: 7001, deliveryId: "d-1", commitSha: HEAD, treeSha: "1".repeat(40) },
    });
  });

  it("publishes nothing from a commit a newer one replaced", async () => {
    gh.head = "b".repeat(40);
    addFile("notes/SKILL.md", "---\nname: notes\ndescription: Takes notes.\n---\n");

    const result = await publishPush(PUSH, store);

    expect(result.check).toMatchObject({ conclusion: "neutral", title: "Superseded by a newer commit" });
    expect(published).toEqual([]);
  });

  it("publishes nothing from a tree GitHub cut short, and says so by email", async () => {
    gh.truncated = true;
    const result = await publishPush(PUSH, store);
    expect(result.check.conclusion).toBe("failure");
    expect(result.emailParagraphs).toHaveLength(1);
  });

  it("emails about a skill that failed", async () => {
    addFile("notes/SKILL.md", "no frontmatter");
    const result = await publishPush(PUSH, store);
    expect(result.check.conclusion).toBe("failure");
    expect(result.emailParagraphs?.[0]).toContain("notes: This skill wasn't published.");
  });
});

describe("githubSkillSource", () => {
  it("lists files and folder tree SHAs, leaving out submodules", () => {
    const source = githubSkillSource({
      token: "t",
      tree: {
        sha: "r".repeat(40),
        truncated: false,
        entries: [
          { path: "notes", type: "tree", mode: "040000", sha: "1".repeat(40) },
          { path: "notes/SKILL.md", type: "blob", mode: "100644", sha: "2".repeat(40), size: 9 },
          { path: "vendor", type: "commit", mode: "160000", sha: "3".repeat(40) },
        ],
      },
      ownerId: "o",
      publisherUserId: "u",
      installationId: 1,
      deliveryId: "d",
      repositoryId: 2,
      repositoryFullName: "ada/Release-Notes",
      commitSha: HEAD,
    });

    expect(source.files.map((f) => f.path)).toEqual(["notes/SKILL.md"]);
    expect(source.folderTreeShas?.get("")).toBe("r".repeat(40));
    expect(source.folderTreeShas?.get("notes")).toBe("1".repeat(40));
    expect(source.rootName).toBe("release-notes");
  });
});
