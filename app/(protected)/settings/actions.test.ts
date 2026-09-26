import { beforeEach, describe, expect, it, vi } from "vitest";

// Proves each action acts only for the session's user, and that the password
// check runs on a separate client before anything changes.
type Call = { op: string; args: unknown[] };

const fake = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  calls: [] as Call[],
  queryResult: { data: [] as unknown, error: null as unknown },
  verifyError: null as unknown,
  verifySignOutScope: undefined as unknown,
  updateUserArgs: null as unknown,
  updateUserError: null as unknown,
}));

function chain() {
  const c: Record<string, unknown> = {};
  for (const op of ["select", "update", "eq", "is", "gt", "order"]) {
    c[op] = (...args: unknown[]) => {
      fake.calls.push({ op, args });
      return c;
    };
  }
  c.then = (resolve: (v: unknown) => unknown) => resolve(fake.queryResult);
  return c;
}

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: (table: string) => {
      fake.calls.push({ op: "from", args: [table] });
      return chain();
    },
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  serverClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: fake.user } }),
      updateUser: async (args: unknown) => {
        fake.updateUserArgs = args;
        return { error: fake.updateUserError };
      },
    },
  }),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      signInWithPassword: async () => ({ error: fake.verifyError }),
      signOut: async (options: { scope?: string }) => {
        fake.verifySignOutScope = options?.scope;
        return { error: null };
      },
    },
  }),
}));

import {
  changePasswordAction,
  listDevicesAction,
  revokeDeviceAction,
} from "./actions";

const ALICE = { id: "11111111-1111-1111-1111-111111111111", email: "a@x.test" };

beforeEach(() => {
  fake.user = ALICE;
  fake.calls = [];
  fake.queryResult = { data: [], error: null };
  fake.verifyError = null;
  fake.verifySignOutScope = undefined;
  fake.updateUserArgs = null;
  fake.updateUserError = null;
});

describe("listDevicesAction", () => {
  it("lists only the session user's live tokens, without hashes", async () => {
    await listDevicesAction();

    expect(fake.calls).toContainEqual({ op: "from", args: ["device_tokens"] });
    expect(fake.calls).toContainEqual({ op: "eq", args: ["user_id", ALICE.id] });
    expect(fake.calls).toContainEqual({ op: "is", args: ["revoked_at", null] });
    expect(fake.calls.some((c) => c.op === "gt" && c.args[0] === "expires_at"))
      .toBe(true);

    const select = fake.calls.find((c) => c.op === "select");
    expect(String(select?.args[0])).not.toContain("hash");
  });

  it("refuses without a session", async () => {
    fake.user = null;
    expect(await listDevicesAction()).toEqual({
      ok: false,
      error: "You must be signed in.",
    });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("revokeDeviceAction", () => {
  it("revokes by id and the session user, so another user's id matches nothing", async () => {
    await revokeDeviceAction("var_dvtk_aaaaaaaaaaaaaa");

    const update = fake.calls.find((c) => c.op === "update");
    expect(update?.args[0]).toMatchObject({ revoked_at: expect.any(String) });
    expect(fake.calls).toContainEqual({
      op: "eq",
      args: ["id", "var_dvtk_aaaaaaaaaaaaaa"],
    });
    expect(fake.calls).toContainEqual({ op: "eq", args: ["user_id", ALICE.id] });
    expect(fake.calls).toContainEqual({ op: "is", args: ["revoked_at", null] });
  });

  it("refuses without a session", async () => {
    fake.user = null;
    expect(await revokeDeviceAction("var_dvtk_aaaaaaaaaaaaaa")).toEqual({
      error: "You must be signed in.",
    });
    expect(fake.calls).toHaveLength(0);
  });
});

describe("changePasswordAction", () => {
  it("changes the password once the current one checks out", async () => {
    expect(await changePasswordAction("old-secret", "new-secret")).toEqual({});
    expect(fake.updateUserArgs).toEqual({ password: "new-secret" });
  });

  it("ends only the check's own session", async () => {
    await changePasswordAction("old-secret", "new-secret");
    expect(fake.verifySignOutScope).toBe("local");
  });

  it("changes nothing when the current password is wrong", async () => {
    fake.verifyError = { message: "Invalid login credentials" };
    expect(await changePasswordAction("wrong", "new-secret")).toEqual({
      error: "That isn't your current password.",
      field: "current",
    });
    expect(fake.updateUserArgs).toBeNull();
  });

  it("rejects a short or unchanged password before checking anything", async () => {
    expect((await changePasswordAction("old-secret", "abc")).field).toBe("new");
    expect(
      (await changePasswordAction("old-secret", "old-secret")).field,
    ).toBe("new");
    expect(fake.updateUserArgs).toBeNull();
  });

  it("refuses without a session", async () => {
    fake.user = null;
    expect(await changePasswordAction("old-secret", "new-secret")).toEqual({
      error: "You must be signed in.",
    });
  });
});
