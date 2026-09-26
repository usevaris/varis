import { beforeEach, describe, expect, it, vi } from "vitest";

// Token resolution is covered in lib/supabase/gateway-actor.test.ts. This
// proves the route asks for the caller's memberships and shapes the list.
const fake = vi.hoisted(() => ({
  auth: null as unknown,
  filters: [] as [string, unknown][],
  result: { data: [] as unknown, error: null as unknown },
}));

vi.mock("@/lib/supabase/gateway-actor", () => ({
  requireStandaloneDeveloper: async () => fake.auth,
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: () => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          fake.filters.push([col, val]);
          return chain;
        },
        returns: async () => fake.result,
      };
      return chain;
    },
  }),
}));

import { GET } from "./route";

const USER_ID = "11111111-1111-1111-1111-111111111111";

const list = () =>
  GET(new Request("http://localhost/api/v1/me/owners"));

beforeEach(() => {
  fake.auth = {
    ok: true,
    developer: { userId: USER_ID, deviceTokenId: "var_dvtk_aaaaaaaaaaaaaa" },
  };
  fake.filters = [];
  fake.result = {
    data: [
      { role: "member", owners: { id: "var_ownr_bbbbbbbbbbbbbb", name: "World Bank" } },
      { role: "admin", owners: { id: "var_ownr_aaaaaaaaaaaaaa", name: "Ada's workspace" } },
    ],
    error: null,
  };
});

describe("GET /v1/me/owners", () => {
  it("lists the caller's owners with their role, sorted by name", async () => {
    const res = await list();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.owners).toEqual([
      { id: "var_ownr_aaaaaaaaaaaaaa", name: "Ada's workspace", role: "admin" },
      { id: "var_ownr_bbbbbbbbbbbbbb", name: "World Bank", role: "member" },
    ]);
    expect(json.request_id).toMatch(/^var_req_/);
  });

  it("asks only for the caller's memberships", async () => {
    await list();
    expect(fake.filters).toEqual([["user_id", USER_ID]]);
  });

  it("passes an auth failure through in the Varis envelope", async () => {
    fake.auth = {
      ok: false,
      status: 401,
      code: "credential_revoked",
      message: "This machine was signed out. Run `varis login`.",
    };
    const res = await list();
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error).toMatchObject({
      code: "unauthorized",
      message: expect.stringContaining("varis login"),
    });
    expect(fake.filters).toHaveLength(0);
  });

  it("returns 500 without detail when the lookup fails", async () => {
    fake.result = { data: null, error: { message: "boom" } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await list();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("boom");
  });
});
