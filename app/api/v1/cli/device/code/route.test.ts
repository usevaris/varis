import { beforeEach, describe, expect, it, vi } from "vitest";

// What create_device_authorisation returned, or the error it raised. The SQL
// itself is covered by supabase/tests/device_code_test.sql; this proves the
// route validates, calls it once, and shapes the RFC 8628 response.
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
import { DEVICE_VERIFICATION_URL } from "@/lib/constants";
import { rateLimit, resetRateLimit } from "@/test/fake-rate-limit";

function start(body: unknown) {
  return POST(
    new Request("http://localhost/api/v1/cli/device/code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  resetRateLimit();
  rpc.calls = [];
  rpc.result = {
    data: {
      device_code: "var_dc_" + "a".repeat(40),
      user_code: "WDJBMJHT",
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      polling_interval_seconds: 5,
    },
    error: null,
  };
});

describe("POST /v1/cli/device/code", () => {
  it("counts each request against the caller's IP", async () => {
    await start({ device_name: "alice-laptop" });
    expect(rateLimit.calls).toHaveLength(1);
    expect(rateLimit.calls[0]!.name).toBe("deviceCode");
    expect(rateLimit.calls[0]!.subject).toMatch(/^ip:[0-9a-f]{64}$/);
  });

  it("answers 429 with Retry-After past the limit, without starting a sign-in", async () => {
    rateLimit.allowed = false;
    const res = await start({ device_name: "alice-laptop" });
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect((await res.json()).error.code).toBe("rate_limited");
    expect(rpc.calls).toEqual([]);
  });

  it("returns the RFC 8628 fields", async () => {
    const res = await start({ device_name: "alice-laptop" });
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json).toMatchObject({
      device_code: "var_dc_" + "a".repeat(40),
      user_code: "WDJB-MJHT",
      verification_uri: DEVICE_VERIFICATION_URL,
      verification_uri_complete: `${DEVICE_VERIFICATION_URL}?code=WDJB-MJHT`,
      interval: 5,
    });
    // Rounded from the stored expiry, so allow a second of clock drift.
    expect(json.expires_in).toBeGreaterThanOrEqual(599);
    expect(json.expires_in).toBeLessThanOrEqual(600);
    expect(json.request_id).toMatch(/^var_req_/);
  });

  it("passes the device name to create_device_authorisation", async () => {
    await start({ device_name: "alice-laptop" });
    expect(rpc.calls).toEqual([
      {
        name: "create_device_authorisation",
        args: { arg_device_name: "alice-laptop" },
      },
    ]);
  });

  it("rejects a missing or blank device name without calling the database", async () => {
    for (const body of [{}, { device_name: "   " }, { device_name: 42 }]) {
      const res = await start(body);
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_request");
    }
    expect(rpc.calls).toHaveLength(0);
  });

  // The database truncates it. Rejecting would fail a sign-in over a hostname
  // the developer never chose.
  it("accepts a device name over 128 characters", async () => {
    const res = await start({ device_name: "x".repeat(300) });
    expect(res.status).toBe(200);
    expect(rpc.calls).toHaveLength(1);
  });

  it("rejects a body that is not JSON", async () => {
    const res = await start("not json");
    expect(res.status).toBe(400);
    expect(rpc.calls).toHaveLength(0);
  });

  it("returns 500 without detail when the database fails", async () => {
    rpc.result = { data: null, error: { message: "boom" } };
    vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await start({ device_name: "alice-laptop" });
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error.code).toBe("internal_error");
    expect(JSON.stringify(json)).not.toContain("boom");
  });
});
