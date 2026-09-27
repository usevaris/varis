import { beforeEach, describe, expect, it, vi } from "vitest";

// A fake query builder that records every filter and returns what the test
// queued. The SQL rules (status transitions, expiry) are the guard trigger's
// job and are covered by device_auth_test.sql; this proves the page asks the
// database the right questions and reads the answers correctly.
type Call = { op: string; args: unknown[] };

const fake = vi.hoisted(() => ({
  calls: [] as Call[],
  selectResult: { data: null as unknown, error: null as unknown },
  updateResult: { data: [] as unknown, error: null as unknown },
}));

function builder(kind: "select" | "update") {
  const chain: Record<string, unknown> = {};
  for (const op of ["select", "eq", "gt", "order", "limit", "update"]) {
    chain[op] = (...args: unknown[]) => {
      fake.calls.push({ op, args });
      return chain;
    };
  }
  chain.maybeSingle = async () => fake.selectResult;
  // An update ends in .select("id"), which is awaited directly.
  chain.then = (resolve: (v: unknown) => unknown) =>
    resolve(kind === "update" ? fake.updateResult : fake.selectResult);
  return chain;
}

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: () => ({
      select: (...args: unknown[]) => {
        fake.calls.push({ op: "select", args });
        return builder("select");
      },
      update: (...args: unknown[]) => {
        fake.calls.push({ op: "update", args });
        return builder("update");
      },
    }),
  }),
}));

import { decideDeviceRequest, findDeviceRequest } from "./device-request";

const USER_ID = "11111111-1111-1111-1111-111111111111";
const inTenMinutes = () => new Date(Date.now() + 600_000).toISOString();

function row(overrides: Record<string, unknown> = {}) {
  return {
    status: "pending",
    device_name: "ada-macbook-pro",
    created_at: new Date().toISOString(),
    expires_at: inTenMinutes(),
    ...overrides,
  };
}

beforeEach(() => {
  fake.calls = [];
  fake.selectResult = { data: null, error: null };
  fake.updateResult = { data: [], error: null };
});

describe("findDeviceRequest", () => {
  it("returns a pending request with what the page shows", async () => {
    fake.selectResult = { data: row(), error: null };
    const result = await findDeviceRequest("WDJBMJHT");
    expect(result).toMatchObject({
      state: "pending",
      userCode: "WDJBMJHT",
      deviceName: "ada-macbook-pro",
    });
  });

  it("looks up the newest handshake with the code", async () => {
    fake.selectResult = { data: row(), error: null };
    await findDeviceRequest("WDJBMJHT");
    expect(fake.calls).toContainEqual({ op: "eq", args: ["user_code", "WDJBMJHT"] });
    expect(fake.calls).toContainEqual({
      op: "order",
      args: ["created_at", { ascending: false }],
    });
  });

  it("reports not found, expired, approved, consumed, and denied", async () => {
    fake.selectResult = { data: null, error: null };
    expect(await findDeviceRequest("WDJBMJHT")).toEqual({ state: "not_found" });

    fake.selectResult = {
      data: row({ expires_at: new Date(Date.now() - 1000).toISOString() }),
      error: null,
    };
    expect(await findDeviceRequest("WDJBMJHT")).toEqual({ state: "expired" });

    fake.selectResult = { data: row({ status: "approved" }), error: null };
    expect(await findDeviceRequest("WDJBMJHT")).toEqual({ state: "approved" });

    // Collected by the CLI. To the person on the page it is still approved.
    fake.selectResult = { data: row({ status: "consumed" }), error: null };
    expect(await findDeviceRequest("WDJBMJHT")).toEqual({ state: "approved" });

    fake.selectResult = { data: row({ status: "denied" }), error: null };
    expect(await findDeviceRequest("WDJBMJHT")).toEqual({ state: "denied" });
  });
});

describe("decideDeviceRequest", () => {
  it("approves only a pending, unexpired row, as the given user", async () => {
    fake.updateResult = { data: [{ id: "var_dvau_x" }], error: null };

    const result = await decideDeviceRequest("WDJBMJHT", USER_ID, "approved");
    expect(result).toEqual({ state: "approved" });

    const update = fake.calls.find((c) => c.op === "update");
    expect(update?.args[0]).toMatchObject({
      status: "approved",
      user_id: USER_ID,
      decided_at: expect.any(String),
    });
    expect(fake.calls).toContainEqual({ op: "eq", args: ["user_code", "WDJBMJHT"] });
    expect(fake.calls).toContainEqual({ op: "eq", args: ["status", "pending"] });
    expect(fake.calls.some((c) => c.op === "gt" && c.args[0] === "expires_at"))
      .toBe(true);
  });

  it("denies the same way", async () => {
    fake.updateResult = { data: [{ id: "var_dvau_x" }], error: null };
    expect(await decideDeviceRequest("WDJBMJHT", USER_ID, "denied")).toEqual({
      state: "denied",
    });
    const update = fake.calls.find((c) => c.op === "update");
    expect(update?.args[0]).toMatchObject({ status: "denied", user_id: USER_ID });
  });

  it("explains why when nothing matched, such as an already-approved code", async () => {
    fake.updateResult = { data: [], error: null };
    fake.selectResult = { data: row({ status: "approved" }), error: null };
    expect(await decideDeviceRequest("WDJBMJHT", USER_ID, "approved")).toEqual({
      state: "approved",
    });
  });

  it("treats the guard trigger's expiry error as expired", async () => {
    fake.updateResult = { data: null, error: { code: "23514" } };
    expect(await decideDeviceRequest("WDJBMJHT", USER_ID, "approved")).toEqual({
      state: "expired",
    });
  });

  it("throws any other database error", async () => {
    fake.updateResult = { data: null, error: { code: "08006" } };
    await expect(decideDeviceRequest("WDJBMJHT", USER_ID, "approved")).rejects
      .toEqual({ code: "08006" });
  });
});
