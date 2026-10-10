import { beforeEach, describe, expect, it, vi } from "vitest";

// resolveActor must find the user's owner through members, filtered to the
// user. The owners policy also shows every owner with a published service, so
// reading owners directly returned someone else's owner once another provider
// published (found in R2).

const db = vi.hoisted(() => ({
  user: { id: "user-1" } as { id: string } | null,
  calls: [] as { table: string; steps: [string, unknown[]][] }[],
  result: { data: { owner_id: "var_ownr_own" }, error: null } as {
    data: unknown;
    error: unknown;
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  serverClient: async () => ({
    auth: { getUser: async () => ({ data: { user: db.user } }) },
    from: (table: string) => {
      const call = { table, steps: [] as [string, unknown[]][] };
      db.calls.push(call);
      const chain = new Proxy(
        {},
        {
          get: (_target, step: string) => (...args: unknown[]) => {
            call.steps.push([step, args]);
            return step === "single" ? Promise.resolve(db.result) : chain;
          },
        },
      );
      return chain;
    },
  }),
}));

import { resolveActor } from "./actor";

beforeEach(() => {
  db.user = { id: "user-1" };
  db.calls = [];
  db.result = { data: { owner_id: "var_ownr_own" }, error: null };
});

describe("resolveActor", () => {
  it("reads the owner from the user's own membership", async () => {
    const result = await resolveActor();

    expect(result).toEqual({
      ok: true,
      actor: { userId: "user-1", ownerId: "var_ownr_own" },
    });
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0]!.table).toBe("members");
    expect(db.calls[0]!.steps).toContainEqual(["eq", ["user_id", "user-1"]]);
  });

  it("never reads owners, which RLS widens to every published provider", async () => {
    await resolveActor();
    expect(db.calls.map((c) => c.table)).not.toContain("owners");
  });

  it("refuses a signed-out caller without querying", async () => {
    db.user = null;
    expect(await resolveActor()).toEqual({ ok: false, error: "Not signed in." });
    expect(db.calls).toEqual([]);
  });

  it("refuses a user with no membership", async () => {
    db.result = { data: null, error: { code: "PGRST116" } };
    expect(await resolveActor()).toEqual({
      ok: false,
      error: "No workspace found for this account.",
    });
  });
});
