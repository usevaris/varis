import { beforeEach, describe, expect, it, vi } from "vitest";

// GitHub and the database as fakes: which repositories the installation
// reads, each one's files, the owner's dashboard skills, and declined links.
// This proves which matches become link requests.
type Row = Record<string, unknown>;
const fake = vi.hoisted(() => ({
  repositories: [] as { id: number; full_name: string; default_branch: string; archived: boolean }[],
  trees: {} as Record<string, string[]>,
  skills: [] as Row[],
  declined: [] as Row[],
  rpcCalls: [] as [string, Row][],
  githubCalls: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("./api", () => ({
  installationToken: async () => "token",
  githubRequest: async () => {
    fake.githubCalls += 1;
    return { repositories: fake.repositories };
  },
}));
vi.mock("./repository", () => ({
  branchHead: async (_token: string, fullName: string) => `${"a".repeat(39)}${fullName.length % 10}`,
  readCommitTree: async (_token: string, fullName: string) => ({
    sha: "t",
    truncated: false,
    entries: (fake.trees[fullName] ?? []).map((path) => ({ path, type: "blob", sha: "b".repeat(40), mode: "100644", size: 10 })),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: (table: string) => {
      const rows = table === "skills" ? fake.skills : fake.declined;
      const chain = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        in: () => chain,
        overrideTypes: async () => ({ data: rows, error: null }),
      };
      return chain;
    },
    rpc: async (name: string, args: Row) => {
      fake.rpcCalls.push([name, args]);
      return { data: name === "record_github_scan" ? `scan-${args.arg_repository_id}` : 1, error: null };
    },
    auth: {
      admin: {
        getUserById: async () => ({
          data: { user: { identities: [{ provider: "github", identity_data: { provider_id: "90001", user_name: "ada" } }] } },
          error: null,
        }),
      },
    },
  }),
}));

const { scanInstallationForSkillLinks } = await import("./connect-scan");
const ARGS = { ownerId: "var_ownr_ada00000000001", userId: "u", installationId: 6001 };

beforeEach(() => {
  fake.repositories = [
    { id: 1, full_name: "ada/skills", default_branch: "main", archived: false },
    { id: 2, full_name: "ada/old", default_branch: "main", archived: true },
  ];
  fake.trees = {
    "ada/skills": ["notes/SKILL.md", "notes/scripts/run.sh", "drafts/SKILL.md", "README.md"],
    "ada/old": ["notes/SKILL.md"],
  };
  fake.skills = [{ id: "var_skll_notes000000001", name: "notes" }, { id: "var_skll_other000000001", name: "other" }];
  fake.declined = [];
  fake.rpcCalls = [];
  fake.githubCalls = 0;
});

describe("scanInstallationForSkillLinks", () => {
  it("asks about each repository skill named like a dashboard skill, on one recorded scan", async () => {
    expect(await scanInstallationForSkillLinks(ARGS)).toEqual({ repositoriesRead: 2, requested: 1 });
    expect(fake.rpcCalls.map(([name]) => name)).toEqual(["record_github_scan", "request_skill_link"]);
    expect(fake.rpcCalls[0][1]).toMatchObject({ arg_repository_id: 1, arg_sender_github_id: 90001, arg_ref: "refs/heads/main" });
    expect(fake.rpcCalls[1][1]).toMatchObject({ arg_name: "notes", arg_delivery_id: "scan-1" });
  });

  it("skips a repository the owner already declined for that skill", async () => {
    fake.declined = [{ skill_id: "var_skll_notes000000001", github_deliveries: { repository_id: 1 } }];
    expect(await scanInstallationForSkillLinks(ARGS)).toMatchObject({ requested: 0 });
    expect(fake.rpcCalls).toEqual([]);
  });

  it("calls GitHub not at all when the owner has no dashboard skills", async () => {
    fake.skills = [];
    expect(await scanInstallationForSkillLinks(ARGS)).toEqual({ repositoriesRead: 0, requested: 0 });
    expect(fake.githubCalls).toBe(0);
  });
});
