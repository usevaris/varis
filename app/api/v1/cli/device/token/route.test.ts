import { beforeEach, describe, expect, it, vi } from "vitest";

// The SQL outcomes are covered by supabase/tests/device_token_test.sql. This
// proves the route turns each one into the OAuth response the CLI expects.
const rpc = vi.hoisted(() => ({
  calls: [] as { name: string; args: Record<string, unknown> }[],
  result: null as { data: unknown; error: unknown } | null,
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      rpc.calls.push({ name, args });
      return { single: async () => rpc.result };
    },
  }),
}));

vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  hitRateLimit: (await import("@/test/fake-rate-limit")).fakeHitRateLimit,
}));

import { POST } from "./route";
import { rateLimit, resetRateLimit } from "@/test/fake-rate-limit";

const DEVICE_CODE = "var_dc_" + "a".repeat(40);

function poll(body: unknown = { device_code: DEVICE_CODE }) {
  return POST(
    new Request("http://localhost/api/v1/cli/device/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

function outcome(
  outcome: string,
  extra: Record<string, unknown> = {},
) {
  rpc.result = {
    data: {
      outcome,
      device_token: null,
      token_expires_at: null,
      polling_interval_seconds: 5,
      ...extra,
    },
    error: null,
  };
}

beforeEach(() => {
  resetRateLimit();
  rpc.calls = [];
  outcome("authorization_pending");
});

describe("POST /v1/cli/device/token", () => {
  it("answers 429 slow_down with Retry-After past the per-IP limit, without polling", async () => {
    rateLimit.allowed = false;
    const res = await poll();
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect((await res.json()).error).toBe("slow_down");
    expect(rpc.calls).toEqual([]);
    expect(rateLimit.calls[0]!.name).toBe("deviceToken");
  });

  it("returns the token on approval, uncached", async () => {
    outcome("approved", {
      device_token: "var_dt_" + "b".repeat(40),
      token_expires_at: new Date(Date.now() + 180 * 86_400_000).toISOString(),
    });

    const res = await poll();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");

    const json = await res.json();
    expect(json).toMatchObject({
      access_token: "var_dt_" + "b".repeat(40),
      token_type: "Bearer",
    });
    expect(json.expires_in).toBeGreaterThan(180 * 86_400 - 5);
    expect(rpc.calls).toEqual([
      { name: "exchange_device_code", args: { arg_device_code: DEVICE_CODE } },
    ]);
  });

  it("answers pending with the interval to wait", async () => {
    const res = await poll();
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: "authorization_pending",
      interval: 5,
    });
  });

  it("answers slow_down with the longer interval", async () => {
    outcome("slow_down", { polling_interval_seconds: 10 });
    const json = await (await poll()).json();
    expect(json).toMatchObject({ error: "slow_down", interval: 10 });
  });

  it("passes the final answers through as OAuth errors", async () => {
    for (const code of ["access_denied", "expired_token", "invalid_grant"]) {
      outcome(code);
      const res = await poll();
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toBe(code);
      expect(json.error_description).toEqual(expect.any(String));
      expect(json).not.toHaveProperty("access_token");
    }
  });

  it("rejects a missing device code without calling the database", async () => {
    for (const body of [{}, { device_code: "" }, { device_code: 7 }, "nope"]) {
      const res = await poll(body);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("invalid_request");
    }
    expect(rpc.calls).toHaveLength(0);
  });

  it("returns server_error without detail when the database fails", async () => {
    rpc.result = { data: null, error: { message: "boom" } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await poll();
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBe("server_error");
    expect(JSON.stringify(json)).not.toContain("boom");
  });
});
