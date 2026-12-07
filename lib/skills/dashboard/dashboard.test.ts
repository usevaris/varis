import { beforeEach, describe, expect, it, vi } from "vitest";

// A small stand-in for Supabase: table reads come from `tables`, filtered by
// eq, neq, is, and in; counts with head: true return a count; each database
// function answers from `rpcs`. The SQL itself is pgTAP's job.
type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let rpcs: Record<
  string,
  (args: Row) => { data?: unknown; error?: { code: string; message: string } }
>;
let identities: { provider: string }[];

function query(table: string) {
  let rows = [...(tables[table] ?? [])];
  let head = false;
  const result =
    () => (head
      ? { count: rows.length, error: null }
      : { data: rows, error: null });
  const chain = {
    select: (
      _columns: string,
      options?: { head?: boolean },
    ) => ((head = options?.head ?? false), chain),
    eq: (
      column: string,
      value: unknown,
    ) => ((rows = rows.filter((r) => r[column] === value)), chain),
    neq: (
      column: string,
      value: unknown,
    ) => ((rows = rows.filter((r) => r[column] !== value)), chain),
    is: (
      column: string,
      value: unknown,
    ) => ((rows = rows.filter((r) => (r[column] ?? null) === value)), chain),
    in: (
      column: string,
      values: unknown[],
    ) => ((rows = rows.filter((r) => values.includes(r[column]))), chain),
    order: () => chain,
    single: () => ({
      overrideTypes: async () => ({ data: rows[0] ?? null, error: null }),
    }),
    overrideTypes: async () => result(),
    then: (resolve: (value: unknown) => unknown) => resolve(result()),
  };
  return chain;
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: query,
    rpc: async (name: string, args: Row) => {
      const { data = null, error = null } = rpcs[name]?.(args) ?? { data: [] };
      return { data, error };
    },
    auth: {
      admin: {
        getUserById: async () => ({
          data: { user: { identities } },
          error: null,
        }),
      },
    },
  }),
}));

const { deprecateSkill, skillDetail, skillsOverview } = await import(
  "./dashboard"
);

const ACTOR = {
  userId: "11111111-1111-1111-1111-111111111111",
  ownerId: "var_ownr_ada00000000001",
};
const NOTES = "var_skll_notes000000001";
const DRAFTS = "var_skll_drafts00000001";

beforeEach(() => {
  identities = [{ provider: "email" }];
  tables = {
    owners: [{ id: ACTOR.ownerId, slug: "ada" }],
    github_installations: [{
      owner_id: ACTOR.ownerId,
      account_login: "ada",
      suspended_at: null,
      removed_at: null,
    }],
    services: [],
    skills: [
      {
        id: NOTES,
        owner_id: ACTOR.ownerId,
        name: "notes",
        description: "Takes notes.",
        price_credits: 10000,
        deprecated_at: null,
        github_repository_id: 42,
        updated_at: "2026-12-01T00:00:00Z",
      },
      {
        id: DRAFTS,
        owner_id: ACTOR.ownerId,
        name: "drafts",
        description: "Drafts.",
        price_credits: 0,
        deprecated_at: null,
        github_repository_id: null,
        updated_at: "2026-12-01T00:00:00Z",
      },
    ],
    skill_versions: [
      {
        id: "var_skvr_notes000000001",
        skill_id: NOTES,
        number: 1,
        status: "approved",
        tier: null,
        change_basis_points: null,
        license_spdx_id: "MIT",
        license_file: null,
        created_at: "2026-11-01T00:00:00Z",
      },
      {
        id: "var_skvr_notes000000002",
        skill_id: NOTES,
        number: 2,
        status: "held",
        tier: "qualifying",
        change_basis_points: 3500,
        license_spdx_id: null,
        license_file: "LICENSE",
        created_at: "2026-11-20T00:00:00Z",
      },
    ],
    github_deliveries: [
      {
        id: "d-new",
        owner_id: ACTOR.ownerId,
        repository_id: 42,
        repository_full_name: "ada/skills",
      },
      {
        id: "d-ask",
        owner_id: ACTOR.ownerId,
        repository_id: 43,
        repository_full_name: "ada/other",
      },
    ],
    skill_link_requests: [
      {
        id: 7,
        skill_id: DRAFTS,
        github_delivery_id: "d-ask",
        status: "pending",
        created_at: "2026-12-01T00:00:00Z",
      },
    ],
    skill_category_assignments: [{ skill_id: NOTES, category_slug: "writing" }],
  };
  rpcs = {
    skill_install_stats: () => ({
      data: [
        {
          skill_id: NOTES,
          skill_version_id: "var_skvr_notes000000001",
          installs: 3,
          updates: 0,
          departures: 1,
          earned_credits: 27000,
        },
        {
          skill_id: NOTES,
          skill_version_id: "var_skvr_notes000000002",
          installs: 0,
          updates: 1,
          departures: 0,
          earned_credits: 900,
        },
      ],
    }),
    skill_version_usage: () => ({
      data: [{ skill_version_id: "var_skvr_notes000000002", usage_count: 5 }],
    }),
    skill_reviews_for_creator: () => ({ data: [] }),
  };
});

describe("skillsOverview", () => {
  it("lists the owner's skills with their source, newest version, installs now, and earnings", async () => {
    const { skills } = await skillsOverview(ACTOR);
    expect(skills.find((s) => s.id === NOTES)).toMatchObject({
      handle: "ada/notes",
      repository: "ada/skills",
      latestVersion: { number: 2, status: "held" },
      liveInstalls: 3,
      earnedCredits: 27900,
    });
    expect(skills.find((s) => s.id === DRAFTS)).toMatchObject({
      repository: null,
      liveInstalls: 0,
      latestVersion: null,
    });
  });

  it("names the repository asking to take over a dashboard skill", async () => {
    const { linkRequests } = await skillsOverview(ACTOR);
    expect(linkRequests).toEqual([
      {
        id: 7,
        skillId: DRAFTS,
        skillName: "drafts",
        repository: "ada/other",
        createdAt: "2026-12-01T00:00:00Z",
      },
    ]);
  });

  it("reports the handle, an unlinked GitHub account, and the app's accounts", async () => {
    const { setup } = await skillsOverview(ACTOR);
    expect(setup).toEqual({
      slug: "ada",
      githubLinked: false,
      installations: [{ login: "ada", suspended: false }],
    });
  });
});

describe("skillDetail", () => {
  it("gives each version its tier, licence, installs, earnings, and update checks", async () => {
    const skill = await skillDetail(ACTOR, NOTES);
    expect(skill?.categories).toEqual(["writing"]);
    expect(
      skill?.versions.map((
        v,
      ) => [
        v.number,
        v.licence,
        v.liveInstalls,
        v.earnedCredits,
        v.usageCount,
      ]),
    ).toEqual([
      [1, "MIT", 2, 27000, 0],
      [2, "custom", 1, 900, 5],
    ]);
  });

  it("returns null for a skill the owner doesn't have", async () => {
    expect(await skillDetail(ACTOR, "var_skll_someoneelse001")).toBeNull();
  });
});

describe("deprecateSkill", () => {
  it("refuses a repository skill with its own reason", async () => {
    rpcs.deprecate_skill = () => ({
      error: { code: "55000", message: "skill_linked_to_repository" },
    });
    expect(await deprecateSkill(ACTOR, NOTES)).toEqual({
      ok: false,
      reason: "linked",
    });
  });

  it("retires a dashboard skill", async () => {
    rpcs.deprecate_skill = () => ({ data: true });
    expect(await deprecateSkill(ACTOR, DRAFTS)).toEqual({ ok: true });
  });
});
