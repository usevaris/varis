import { beforeEach, describe, expect, it, vi } from "vitest";

// The lookup reads the listing through search_skills, as find_skill does,
// and for a member, which of their agents have the skill. A filter on an
// embedded table ("agents.owner_id") reads the nested row, as PostgREST does.
type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let auth: unknown;

const read = (row: Row, column: string) =>
  column.split(".").reduce<unknown>(
    (value, key) => (value as Row | undefined)?.[key],
    row,
  );

function query(table: string) {
  let rows = [...(tables[table] ?? [])];
  const chain = {
    select: () => chain,
    eq: (
      column: string,
      value: unknown,
    ) => ((rows = rows.filter((r) => read(r, column) === value)), chain),
    is: (
      column: string,
      value: unknown,
    ) => ((rows = rows.filter((r) => (read(r, column) ?? null) === value)),
      chain),
    maybeSingle: () => ({
      overrideTypes: async () => ({ data: rows[0] ?? null, error: null }),
    }),
    overrideTypes: async () => ({ data: rows, error: null }),
  };
  return chain;
}

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: query,
    rpc: async () => ({
      data: [{
        id: SKILL,
        handle: "ada/notes",
        name: "notes",
        description: "Takes notes.",
        owner_name: "Ada",
        price_credits: 10250,
        version_number: 2,
        licence: "MIT",
        categories: ["writing"],
      }],
      error: null,
    }),
  }),
}));
vi.mock(
  "@/lib/supabase/gateway-actor",
  () => ({ resolveAgentOrDeveloper: async () => auth }),
);

const { GET } = await import("./lookup");

const SKILL = "var_skll_notes000000001";
const USER_ID = "11111111-1111-1111-1111-111111111111";
const OWNER_ID = "var_ownr_grace000000001";
const mine = (id: string) => ({
  agent_id: id,
  skill_id: SKILL,
  closed_at: null,
  agents: { owner_id: OWNER_ID, created_by_user_id: USER_ID, revoked_at: null },
});

const lookup = (owner: string, name: string) =>
  GET(new Request(`http://localhost/api/v1/skills/${owner}/${name}`), {
    params: Promise.resolve({ owner, name }),
  });

beforeEach(() => {
  auth = {
    ok: true,
    actor: {
      kind: "developer",
      userId: USER_ID,
      ownerId: OWNER_ID,
      role: "admin",
    },
  };
  tables = {
    owners: [{ id: "var_ownr_ada00000000001", slug: "ada" }],
    skills: [{ id: SKILL, owner_id: "var_ownr_ada00000000001", name: "notes" }],
    skill_installs: [
      mine("var_agnt_gracelaptop001"),
      {
        ...mine("var_agnt_someoneelse001"),
        agents: {
          owner_id: OWNER_ID,
          created_by_user_id: "22222222-2222-2222-2222-222222222222",
          revoked_at: null,
        },
      },
    ],
  };
});

describe("GET /v1/skills/{owner}/{name}", () => {
  it("shows the listing, and which of the member's agents have it", async () => {
    const res = await lookup("ada", "notes");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      skill: {
        id: SKILL,
        handle: "ada/notes",
        publisher: "Ada",
        price_usd: "1.0250",
        version: 2,
        licence: "MIT",
      },
      installed_on: ["var_agnt_gracelaptop001"],
    });
  });

  it("leaves out installed_on for an agent", async () => {
    auth = {
      ok: true,
      actor: {
        kind: "agent",
        agentId: "var_agnt_gracelaptop001",
        ownerId: OWNER_ID,
        credentialId: "c",
      },
    };
    expect(await (await lookup("ada", "notes")).json()).not.toHaveProperty(
      "installed_on",
    );
  });

  it("answers 404 for a handle no skill has", async () => {
    expect((await lookup("ada", "missing")).status).toBe(404);
  });

  it("reads a skill by its ID, from one path segment, with its handle", async () => {
    const response = await GET(
      new Request(`http://localhost/api/v1/skills/${SKILL}`),
      {
        params: Promise.resolve({ owner: SKILL }),
      },
    );
    expect(response.status).toBe(200);
    expect((await response.json()).skill).toMatchObject({
      id: SKILL,
      handle: "ada/notes",
    });
  });

  it("answers 404 for one segment that isn't an ID, such as an owner's slug", async () => {
    const response = await GET(
      new Request("http://localhost/api/v1/skills/ada"),
      {
        params: Promise.resolve({ owner: "ada" }),
      },
    );
    expect(response.status).toBe(404);
  });
});
