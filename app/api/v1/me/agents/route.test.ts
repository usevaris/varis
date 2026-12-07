import { beforeEach, describe, expect, it, vi } from "vitest";

// Token and membership checks are covered in lib/supabase/gateway-actor.test.ts.
// This proves the route lists only the caller's live agents in the owner, with
// each one's skills folder.
const fake = vi.hoisted(() => ({
  auth: null as unknown,
  filters: [] as [string, string, unknown][],
  result: { data: [] as unknown, error: null as unknown },
}));

vi.mock("@/lib/supabase/gateway-actor", () => ({
  requireDeveloperWithMembership: async () => fake.auth,
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: () => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (col: string, val: unknown) => (fake.filters.push(["eq", col, val]), chain),
        is: (col: string, val: unknown) => (fake.filters.push(["is", col, val]), chain),
        order: () => chain,
        overrideTypes: async () => fake.result,
      };
      return chain;
    },
  }),
}));

import { GET } from "./route";

const USER_ID = "11111111-1111-1111-1111-111111111111";
const OWNER_ID = "var_ownr_aaaaaaaaaaaaaa";

const list = () => GET(new Request("http://localhost/api/v1/me/agents"));

beforeEach(() => {
  fake.auth = { ok: true, actor: { kind: "developer", userId: USER_ID, ownerId: OWNER_ID, role: "admin" } };
  fake.filters = [];
  fake.result = {
    data: [
      { id: "var_agnt_aaaaaaaaaaaaaa", name: "Laptop", client_name: "Claude Code", created_at: "2026-11-01T00:00:00Z" },
      { id: "var_agnt_bbbbbbbbbbbbbb", name: "Script", client_name: null, created_at: "2026-11-02T00:00:00Z" },
    ],
    error: null,
  };
});

describe("GET /v1/me/agents", () => {
  it("lists the caller's agents with the skills folder for each one's app", async () => {
    const res = await list();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.agents).toEqual([
      { id: "var_agnt_aaaaaaaaaaaaaa", name: "Laptop", client_name: "Claude Code", skills_folder: "~/.claude/skills", created_at: "2026-11-01T00:00:00Z" },
      { id: "var_agnt_bbbbbbbbbbbbbb", name: "Script", client_name: null, skills_folder: "~/.agents/skills", created_at: "2026-11-02T00:00:00Z" },
    ]);
  });

  it("asks only for live agents the caller created in the owner", async () => {
    await list();
    expect(fake.filters).toEqual([
      ["eq", "owner_id", OWNER_ID],
      ["eq", "created_by_user_id", USER_ID],
      ["is", "revoked_at", null],
    ]);
  });

  it("passes an auth failure through in the Varis envelope", async () => {
    fake.auth = { ok: false, status: 403, code: "not_a_member", message: "Not a member of this owner." };
    const res = await list();
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatchObject({ code: "forbidden", message: "Not a member of this owner." });
  });
});
