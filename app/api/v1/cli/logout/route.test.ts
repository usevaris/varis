import { beforeEach, describe, expect, it, vi } from "vitest";

// Token resolution is covered in lib/supabase/gateway-actor.test.ts. This
// proves logout revokes exactly the calling token, for its own user.
const fake = vi.hoisted(() => ({
  auth: null as unknown,
  update: null as Record<string, unknown> | null,
  filters: [] as [string, unknown][],
  result: { error: null as unknown },
}));

vi.mock("@/lib/supabase/gateway-actor", () => ({
  requireStandaloneDeveloper: async () => fake.auth,
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: () => {
      const chain: Record<string, unknown> = {
        update: (values: Record<string, unknown>) => {
          fake.update = values;
          return chain;
        },
        eq: (col: string, val: unknown) => {
          fake.filters.push([col, val]);
          return chain;
        },
        is: (col: string, val: unknown) => {
          fake.filters.push([col, val]);
          return chain;
        },
        then: (resolve: (v: unknown) => unknown) => resolve(fake.result),
      };
      return chain;
    },
  }),
}));

import { POST } from "./route";

const USER_ID = "11111111-1111-1111-1111-111111111111";
const TOKEN_ID = "var_dvtk_aaaaaaaaaaaaaa";

const logout = () =>
  POST(new Request("http://localhost/api/v1/cli/logout", { method: "POST" }));

beforeEach(() => {
  fake.auth = { ok: true, developer: { userId: USER_ID, deviceTokenId: TOKEN_ID } };
  fake.update = null;
  fake.filters = [];
  fake.result = { error: null };
});

describe("POST /v1/cli/logout", () => {
  it("revokes the calling token, for its own user only", async () => {
    const res = await logout();
    expect(res.status).toBe(200);
    expect((await res.json()).signed_out).toBe(true);

    expect(fake.update).toMatchObject({ revoked_at: expect.any(String) });
    expect(fake.filters).toEqual([
      ["id", TOKEN_ID],
      ["user_id", USER_ID],
      ["revoked_at", null],
    ]);
  });

  it("passes an auth failure through and revokes nothing", async () => {
    fake.auth = {
      ok: false,
      status: 401,
      code: "credential_revoked",
      message: "This machine was signed out. Run `varis login`.",
    };
    const res = await logout();
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("unauthorized");
    expect(fake.update).toBeNull();
  });

  it("returns 500 without detail when the revoke fails", async () => {
    fake.result = { error: { message: "boom" } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await logout();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("boom");
  });
});
