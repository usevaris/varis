import { beforeEach, describe, expect, it, vi } from "vitest";

// A small stand-in for Supabase: table reads come from `tables`, filtered by
// eq, is, and in; each database function answers from `rpcs`. Whether the SQL
// is right is the pgTAP suite's job (skill_ledger_test.sql).
type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let rpcs: Record<
  string,
  (
    args: Row,
  ) => {
    data?: unknown;
    error?: { message: string; details?: string; code?: string };
  }
>;
let rpcCalls: string[];

function query(table: string) {
  let rows = [...(tables[table] ?? [])];
  const chain = {
    select: () => chain,
    eq: (
      column: string,
      value: unknown,
    ) => ((rows = rows.filter((r) => r[column] === value)), chain),
    is: (
      column: string,
      value: unknown,
    ) => ((rows = rows.filter((r) => (r[column] ?? null) === value)), chain),
    in: (
      column: string,
      values: unknown[],
    ) => ((rows = rows.filter((r) => values.includes(r[column]))), chain),
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => ({
      overrideTypes: async () => ({ data: rows[0] ?? null, error: null }),
    }),
    single: () => ({
      overrideTypes: async () => ({
        data: rows[0],
        error: rows[0] ? null : { code: "PGRST116" },
      }),
    }),
    overrideTypes: async () => ({ data: rows, error: null }),
  };
  return chain;
}

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: query,
    rpc: async (name: string, args: Row) => {
      rpcCalls.push(name);
      const handler = rpcs[name];
      if (!handler) throw new Error(`unexpected rpc ${name}`);
      const { data = null, error = null } = handler(args);
      return { data, error };
    },
  }),
}));

vi.mock("@/lib/skills/delivery/deliver", () => ({
  deliveredArchive: async () => ({
    skillName: "notes",
    bytes: Buffer.from(""),
    sha256: "f".repeat(64),
  }),
  deliveredBundle: async () => ({
    skillName: "notes",
    publishedAt: new Date(0),
    files: [
      {
        path: "notes/SKILL.md",
        bytes: new TextEncoder().encode("# Notes\n"),
        executable: false,
      },
      {
        path: "notes/logo.png",
        bytes: new Uint8Array([0x89, 0x50, 0x00, 0x01]),
        executable: false,
      },
    ],
  }),
}));

const { getSkill, NOT_LICENSED_MESSAGE } = await import("./get-skill");

const ACTOR = {
  kind: "agent" as const,
  agentId: "var_agnt_graceagent0001",
  ownerId: "var_ownr_grace000000001",
  credentialId: "c",
};
const SKILL = "var_skll_notes000000001";
const VERSION = "var_skvr_notes000000001";
const FINGERPRINT = "var_fgpt_grace000000001";

const input = (overrides = {}) => ({
  actor: ACTOR,
  identifier: SKILL,
  delivery: "link" as const,
  includeBundle: false,
  acceptQualifyingUpdate: null,
  ...overrides,
});

beforeEach(() => {
  process.env.LINK_SIGNING_SECRET = "test-link-secret";
  rpcCalls = [];
  tables = {
    owners: [{ id: "var_ownr_ada00000000001", slug: "ada" }],
    skills: [{
      id: SKILL,
      owner_id: "var_ownr_ada00000000001",
      name: "notes",
      successor_skill_id: null,
    }],
    skill_installs: [],
    skill_version_installs: [],
    agents: [{ id: ACTOR.agentId, client_name: "Claude Code" }],
    skill_versions: [{
      id: VERSION,
      number: 2,
      skills: { id: SKILL, name: "notes", owners: { slug: "ada" } },
    }],
  };
  rpcs = {
    install_skill: () => ({
      data: [{
        agent_id: ACTOR.agentId,
        fingerprint: FINGERPRINT,
        skill_version_id: VERSION,
        charged_credits: 10250,
        installed: true,
      }],
    }),
    search_skills: () => ({
      data: [{ id: SKILL, handle: "ada/notes", price_credits: 10250 }],
    }),
    record_skill_check_in: () => ({}),
  };
});

// An install of the skill at VERSION, owned by `agentId`: the install row, and
// its delivery with the install embedded, as the upward read returns it.
function installFor(agentId: string) {
  const install = {
    fingerprint: FINGERPRINT,
    agent_id: agentId,
    skill_id: SKILL,
    closed_at: null,
  };
  tables.skill_installs = [install];
  tables.skill_version_installs = [{
    fingerprint: FINGERPRINT,
    skill_version_id: VERSION,
    skill_installs: install,
  }];
}

describe("getSkill", () => {
  it("installs a skill the agent doesn't have, with a link that unpacks into its app's skills folder", async () => {
    const result = await getSkill(input());
    expect(result).toMatchObject({
      ok: true,
      body: {
        status: "installed",
        skill: { id: SKILL, handle: "ada/notes", name: "notes", version: 2 },
        fingerprint: FINGERPRINT,
        charged_usd: "1.0250",
        bundle: {
          delivery: "link",
          sha256: "f".repeat(64),
          folder: "~/.claude/skills",
        },
      },
    });
    if (!result.ok || result.body.bundle?.delivery !== "link") {
      throw new Error("expected a link");
    }
    expect(result.body.bundle.command).toBe(
      `mkdir -p ~/.claude/skills && curl -fsSL "${result.body.bundle.url}" | tar -xz -C ~/.claude/skills`,
    );
  });

  it("finds a skill by its owner/name handle", async () => {
    const result = await getSkill(input({ identifier: "ada/notes" }));
    expect(result.ok && result.body.status).toBe("installed");
  });

  it("sends files inline, as text or base64, for an agent without a shell", async () => {
    const result = await getSkill(input({ delivery: "inline" }));
    if (!result.ok || result.body.bundle?.delivery !== "inline") {
      throw new Error("expected inline files");
    }
    expect(result.body.bundle.files).toEqual([
      {
        path: "notes/SKILL.md",
        executable: false,
        encoding: "utf8",
        content: "# Notes\n",
      },
      {
        path: "notes/logo.png",
        executable: false,
        encoding: "base64",
        content: "iVAAAQ==",
      },
    ]);
  });

  it("earns the first-action grant when the balance can't cover a first install, then installs", async () => {
    let attempts = 0;
    rpcs.install_skill = () =>
      ++attempts === 1
        ? { error: { message: "insufficient_funds", details: "10250" } }
        : {
          data: [{
            agent_id: ACTOR.agentId,
            fingerprint: FINGERPRINT,
            skill_version_id: VERSION,
            charged_credits: 10250,
            installed: true,
          }],
        };
    rpcs.grant_first_invocation_credits = () => ({ data: 20000 });

    const result = await getSkill(input());
    expect(result.ok && result.body.status).toBe("installed");
    expect(rpcCalls).toEqual([
      "install_skill",
      "search_skills",
      "grant_first_invocation_credits",
      "install_skill",
    ]);
  });

  it("asks for a top-up, with a funding link, when there's no grant to give", async () => {
    rpcs.install_skill = () => ({
      error: { message: "insufficient_funds", details: "10250" },
    });
    rpcs.grant_first_invocation_credits = () => ({ data: 0 });

    const result = await getSkill(input());
    expect(result).toMatchObject({
      ok: false,
      status: 402,
      error: { code: "insufficient_funds", shortfall_usd: "1.0250" },
    });
    expect(!result.ok && result.error.funding_url).toMatch(/\/fund\//);
  });

  it("updates an install the agent has, by fingerprint", async () => {
    installFor(ACTOR.agentId);
    rpcs.deliver_skill_update = () => ({
      data: [{
        status: "updated",
        fingerprint: FINGERPRINT,
        skill_version_id: VERSION,
        tier: "qualifying",
        charged_credits: 1025,
        problem: null,
        shortfall_credits: null,
        replaced_skill_id: null,
      }],
    });

    const result = await getSkill(input({ identifier: FINGERPRINT }));
    expect(result).toMatchObject({
      ok: true,
      body: { status: "updated", charged_usd: "0.1025", notices: [] },
    });
    expect(result.ok && result.body.bundle).toBeDefined();
  });

  it("updates the install when the agent names the skill it already has, never buying it twice", async () => {
    installFor(ACTOR.agentId);
    rpcs.deliver_skill_update = () => ({
      data: [{
        status: "up_to_date",
        fingerprint: FINGERPRINT,
        skill_version_id: VERSION,
        tier: null,
        charged_credits: 0,
        problem: null,
        shortfall_credits: null,
        replaced_skill_id: null,
      }],
    });

    const result = await getSkill(input());
    expect(result).toMatchObject({
      ok: true,
      body: { status: "up_to_date", charged_usd: "0.00" },
    });
    expect(result.ok && result.body.bundle).toBeUndefined();
    expect(rpcCalls).toEqual(["record_skill_check_in", "deliver_skill_update"]);
  });

  it("still delivers when recording the check-in fails", async () => {
    installFor(ACTOR.agentId);
    rpcs.deliver_skill_update = () => ({
      data: [{
        status: "up_to_date",
        fingerprint: FINGERPRINT,
        skill_version_id: VERSION,
        tier: null,
        charged_credits: 0,
        problem: null,
        shortfall_credits: null,
        replaced_skill_id: null,
      }],
    });
    rpcs.record_skill_check_in = () => ({ error: { message: "boom" } });

    const result = await getSkill(input({ identifier: FINGERPRINT }));
    expect(result.ok && result.body.status).toBe("up_to_date");
  });

  it("explains a declined paid update and keeps the version the agent has", async () => {
    installFor(ACTOR.agentId);
    rpcs.deliver_skill_update = () => ({
      data: [{
        status: "declined",
        fingerprint: FINGERPRINT,
        skill_version_id: VERSION,
        tier: "qualifying",
        charged_credits: 0,
        problem: "needs_acceptance",
        shortfall_credits: null,
        replaced_skill_id: null,
      }],
    });

    const result = await getSkill(input({ identifier: FINGERPRINT }));
    expect(result).toMatchObject({
      ok: true,
      body: { status: "update_declined" },
    });
    expect(result.ok && result.body.notices[0]).toContain(
      "accept_qualifying_update set to true",
    );
  });

  it("tells the agent when a deprecated skill's successor was delivered instead", async () => {
    installFor(ACTOR.agentId);
    rpcs.deliver_skill_update = () => ({
      data: [{
        status: "updated",
        fingerprint: FINGERPRINT,
        skill_version_id: VERSION,
        tier: "free",
        charged_credits: 0,
        problem: null,
        shortfall_credits: null,
        replaced_skill_id: "var_skll_oldnotes0000001",
      }],
    });

    const result = await getSkill(input({ identifier: FINGERPRINT }));
    expect(result.ok && result.body.notices[0]).toContain(
      "var_skll_oldnotes0000001, was deprecated",
    );
  });

  it("counts a check on another agent's copy before turning the agent away", async () => {
    installFor("var_agnt_someoneelse001");

    const result = await getSkill(input({ identifier: FINGERPRINT }));
    expect(result).toMatchObject({ ok: false, status: 403 });
    expect(rpcCalls[0]).toBe("record_skill_check_in");
  });

  it("refuses another agent's fingerprint, offering a copy of the agent's own", async () => {
    installFor("var_agnt_someoneelse001");

    const result = await getSkill(input({ identifier: FINGERPRINT }));
    expect(result).toMatchObject({
      ok: false,
      status: 403,
      error: {
        message: NOT_LICENSED_MESSAGE,
        offer: { skill_id: SKILL, handle: "ada/notes", price_usd: "1.0250" },
      },
    });
  });

  it("rejects a reference that isn't an ID, a handle, or a fingerprint", async () => {
    expect(await getSkill(input({ identifier: "not a skill" }))).toMatchObject({
      ok: false,
      status: 400,
    });
  });
});
