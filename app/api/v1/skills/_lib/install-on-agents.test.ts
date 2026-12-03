import { beforeEach, describe, expect, it, vi } from "vitest";

// A small stand-in for Supabase, as in get-skill.test.ts: table reads come
// from `tables`, filtered by eq, is, and in; each database function answers
// from `rpcs`. The SQL itself is the pgTAP suite's job (skill_ledger_test.sql).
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
let rpcCalls: [string, Row][];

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

const db = {
  from: query,
  rpc: async (name: string, args: Row) => {
    rpcCalls.push([name, args]);
    const handler = rpcs[name];
    if (!handler) throw new Error(`unexpected rpc ${name}`);
    const { data = null, error = null } = handler(args);
    return { data, error };
  },
};

vi.mock("@/lib/supabase/admin", () => ({ adminClient: () => db }));
vi.mock("@/lib/supabase/gateway-actor", () => ({
  PERMISSIONS: { skillsInstall: "skills:install" },
  requireDeveloperWithMembership: async () => ({ ok: true, actor: ACTOR }),
}));
vi.mock("@/lib/skills/delivery/deliver", () => ({
  deliveredArchive: async () => ({
    skillName: "notes",
    bytes: Buffer.from(""),
    sha256: "f".repeat(64),
  }),
}));

const { installOnAgents, POST } = await import("./install-on-agents");

const USER_ID = "11111111-1111-1111-1111-111111111111";
const OWNER_ID = "var_ownr_grace000000001";
const ACTOR = {
  kind: "developer" as const,
  userId: USER_ID,
  ownerId: OWNER_ID,
  role: "admin" as const,
};
const SKILL = "var_skll_notes000000001";
const VERSION = "var_skvr_notes000000002";
const LAPTOP = "var_agnt_gracelaptop001";
const SCRIPT = "var_agnt_gracescript001";

const agent = (id: string, clientName: string | null) => ({
  id,
  client_name: clientName,
  owner_id: OWNER_ID,
  created_by_user_id: USER_ID,
  revoked_at: null,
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
    agents: [agent(LAPTOP, "Claude Code"), agent(SCRIPT, null)],
    skill_versions: [{
      id: VERSION,
      number: 2,
      skills: { id: SKILL, name: "notes", owners: { slug: "ada" } },
    }],
  };
  rpcs = {
    install_skill: (args) => ({
      data: (args.arg_agent_ids as string[]).map((id) => ({
        agent_id: id,
        fingerprint: `var_fgpt_${id.slice(9)}`,
        skill_version_id: VERSION,
        charged_credits: 10250,
        installed: true,
      })),
    }),
  };
});

const body = (agentIds: string[]) => ({
  agentIds,
  acceptQualifyingUpdate: null,
});

describe("installOnAgents", () => {
  it("installs on several agents in one charge, each with its own link into its app's folder", async () => {
    const result = await installOnAgents(
      db as never,
      ACTOR,
      "ada/notes",
      body([LAPTOP, SCRIPT]),
    );

    expect(result).toMatchObject({
      ok: true,
      body: {
        skill: { id: SKILL, handle: "ada/notes", name: "notes" },
        charged_usd: "2.05",
        agents: [
          {
            agent_id: LAPTOP,
            status: "installed",
            version: 2,
            charged_usd: "1.0250",
            bundle: { folder: "~/.claude/skills" },
          },
          {
            agent_id: SCRIPT,
            status: "installed",
            version: 2,
            charged_usd: "1.0250",
            bundle: { folder: "~/.agents/skills" },
          },
        ],
      },
    });
    expect(rpcCalls).toEqual([
      ["install_skill", {
        arg_owner_id: OWNER_ID,
        arg_skill_id: SKILL,
        arg_agent_ids: [LAPTOP, SCRIPT],
        arg_user_id: USER_ID,
      }],
    ]);
  });

  it("updates an agent that has the skill, installs on the other, and records no check-in", async () => {
    tables.skill_installs = [{
      fingerprint: "var_fgpt_laptop00000001",
      agent_id: LAPTOP,
      skill_id: SKILL,
      closed_at: null,
    }];
    rpcs.deliver_skill_update = () => ({
      data: [{
        status: "updated",
        fingerprint: "var_fgpt_laptop00000001",
        skill_version_id: VERSION,
        tier: "free",
        charged_credits: 0,
        problem: null,
        shortfall_credits: null,
        replaced_skill_id: null,
      }],
    });

    const result = await installOnAgents(
      db as never,
      ACTOR,
      "ada/notes",
      body([LAPTOP, SCRIPT]),
    );

    expect(result.ok && result.body.agents.map((a) => [a.agent_id, a.status]))
      .toEqual([
        [LAPTOP, "updated"],
        [SCRIPT, "installed"],
      ]);
    expect(rpcCalls.map(([name]) => name)).toEqual([
      "install_skill",
      "deliver_skill_update",
    ]);
    expect(rpcCalls[0][1].arg_agent_ids).toEqual([SCRIPT]);
  });

  it("marks a paid update that waits for consent, and not one the owner refuses", async () => {
    tables.skill_installs = [
      {
        fingerprint: "var_fgpt_laptop00000001",
        agent_id: LAPTOP,
        skill_id: SKILL,
        closed_at: null,
      },
      {
        fingerprint: "var_fgpt_script00000001",
        agent_id: SCRIPT,
        skill_id: SKILL,
        closed_at: null,
      },
    ];
    rpcs.deliver_skill_update = (args) => ({
      data: [{
        status: "declined",
        fingerprint: args.arg_fingerprint,
        skill_version_id: VERSION,
        tier: "qualifying",
        charged_credits: 0,
        problem: args.arg_fingerprint === "var_fgpt_laptop00000001"
          ? "needs_acceptance"
          : "owner_declines",
        shortfall_credits: null,
        replaced_skill_id: null,
      }],
    });

    const result = await installOnAgents(
      db as never,
      ACTOR,
      "ada/notes",
      body([LAPTOP, SCRIPT]),
    );

    expect(
      result.ok &&
        result.body.agents.map((
          a,
        ) => [a.agent_id, a.status, a.awaiting_acceptance]),
    ).toEqual([
      [LAPTOP, "update_declined", true],
      [SCRIPT, "update_declined", undefined],
    ]);
  });

  it("refuses an agent that isn't the member's, before charging anything", async () => {
    tables.agents[1].created_by_user_id =
      "22222222-2222-2222-2222-222222222222";

    const result = await installOnAgents(
      db as never,
      ACTOR,
      "ada/notes",
      body([LAPTOP, SCRIPT]),
    );

    expect(result).toMatchObject({
      ok: false,
      status: 403,
      error: { message: expect.stringContaining(SCRIPT) },
    });
    expect(rpcCalls).toEqual([]);
  });

  it("asks for a top-up for the whole set, with a funding link", async () => {
    rpcs.install_skill = () => ({
      error: { message: "insufficient_funds", details: "20500" },
    });

    const result = await installOnAgents(
      db as never,
      ACTOR,
      "ada/notes",
      body([LAPTOP, SCRIPT]),
    );

    expect(result).toMatchObject({
      ok: false,
      status: 402,
      error: { code: "insufficient_funds", shortfall_credits: 20500 },
    });
    expect(!result.ok && result.error.funding_url).toMatch(/\/fund\//);
  });

  it("answers 404 for a handle no skill has", async () => {
    expect(
      await installOnAgents(db as never, ACTOR, "ada/missing", body([LAPTOP])),
    ).toMatchObject({ ok: false, status: 404 });
  });
});

describe("POST /v1/skills/{owner}/{name}/install", () => {
  const post = (json: unknown) =>
    POST(
      new Request("http://localhost/api/v1/skills/ada/notes/install", {
        method: "POST",
        body: JSON.stringify(json),
      }),
      { params: Promise.resolve({ owner: "ada", name: "notes" }) },
    );

  it("rejects a body without agent IDs", async () => {
    const res = await post({ agent_ids: [] });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_request");
  });

  it("returns the install in the Varis envelope", async () => {
    const res = await post({ agent_ids: [LAPTOP] });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.agents[0]).toMatchObject({
      agent_id: LAPTOP,
      status: "installed",
    });
    expect(json.request_id).toMatch(/^var_req_/);
  });
});
