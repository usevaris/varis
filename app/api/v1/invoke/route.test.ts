import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Env before any module under test reads it.
vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { generateKeyPairSync } = require("node:crypto");
  const { privateKey } = generateKeyPairSync("ed25519");
  process.env.VARIS_SIGNING_PRIVATE_KEY = Buffer.from(
    privateKey.export({ type: "pkcs8", format: "pem" }),
  ).toString("base64");
  process.env.VARIS_SIGNING_KEY_ID = "test-key";
  process.env.LINK_SIGNING_SECRET = "test-funding-secret";
  process.env.INVOCATION_DATA_KEY_V1 = Buffer.alloc(32, 1).toString("base64");
});

vi.mock("@/lib/supabase/admin", async () => ({
  adminClient: (await import("@/test/fake-gateway-db")).fakeAdmin,
}));

vi.mock("next/server", () => ({ after: () => {} }));

vi.mock("@/lib/gateway/endpoint-address", () => ({
  resolvesToPublicAddress: async () => true,
}));

vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  hitRateLimit: (await import("@/test/fake-rate-limit")).fakeHitRateLimit,
}));

import { AGENT_KEY, resetDb, SERVICE_ID } from "@/test/fake-gateway-db";
import { clearValidatorCache } from "@/lib/gateway/validators";
import { resetRateLimit } from "@/test/fake-rate-limit";
import { POST } from "./route";

const fetchMock = vi.fn();

function invoke(headers: Record<string, string> = {}) {
  return POST(
    new Request("http://localhost/api/v1/invoke", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${AGENT_KEY}`,
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify({ service_id: SERVICE_ID, input: { city: "Lagos" } }),
    }),
  );
}

beforeEach(() => {
  resetRateLimit();
  resetDb();
  clearValidatorCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/v1/invoke (deprecated)", () => {
  it("still runs the call, and names its successor", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));

    const response = await invoke({ "Idempotency-Key": "idem-1" });

    expect(response.status).toBe(200);
    expect((await response.json()).output).toEqual({ temp_c: 31 });
    expect(response.headers.get("Deprecation")).toBe("@1793491200");
    expect(response.headers.get("Link")).toBe(
      '<https://api.usevaris.com/v1/invocations>; rel="successor-version"',
    );
  });

  it("marks an error response as deprecated too", async () => {
    const response = await invoke();

    expect(response.status).toBe(400);
    expect(response.headers.get("Deprecation")).toBe("@1793491200");
  });
});
