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
  process.env.FUNDING_LINK_SECRET = "test-funding-secret";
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

import {
  AGENT_KEY,
  CONSUMER,
  db,
  DEVICE_TOKEN,
  resetDb,
  SERVICE_ID,
} from "@/test/fake-gateway-db";
import { clearValidatorCache } from "@/lib/gateway/validators";
import { rateLimit, resetRateLimit } from "@/test/fake-rate-limit";
import { POST as invoke } from "@/app/api/v1/invocations/route";
import { GET } from "./route";

const INVOCATION_ID = "var_invk_00000000000001";
const fetchMock = vi.fn();

function invokeOnce() {
  return invoke(
    new Request("http://localhost/api/v1/invocations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${AGENT_KEY}`,
        "Idempotency-Key": "idem-1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ service_id: SERVICE_ID, input: { city: "Lagos" } }),
    }),
  );
}

function lookUp(invocationId = INVOCATION_ID, token = AGENT_KEY) {
  return GET(
    new Request(`http://localhost/api/v1/invocations/${invocationId}`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
    { params: Promise.resolve({ invocation_id: invocationId }) },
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

describe("GET /api/v1/invocations/{invocation_id}", () => {
  it("returns a successful invocation's output, without charging or calling the provider", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    await invokeOnce();
    const before = db.balances[CONSUMER];

    const response = await lookUp();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      invocation_id: INVOCATION_ID,
      status: "success",
      replayed: true,
      output: { temp_c: 31 },
    });
    expect(response.headers.get("X-Varis-Invocation-Id")).toBe(INVOCATION_ID);
    expect(response.headers.get("Idempotency-Key")).toBeNull();
    expect(db.balances[CONSUMER]).toBe(before);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("returns a running invocation's progress, with Retry-After", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ status: "started", message: "Queued" }, { status: 202 }),
    );
    await invokeOnce();

    const response = await lookUp();

    expect(response.status).toBe(202);
    expect(response.headers.get("Retry-After")).toBe("30");
    expect(await response.json()).toMatchObject({
      invocation_id: INVOCATION_ID,
      status: "in_progress",
      replayed: true,
      provider_message: "Queued",
      retry_after_seconds: 30,
    });
  });

  it("returns a failed invocation's error", async () => {
    fetchMock.mockResolvedValueOnce(new Response("boom", { status: 500 }));
    await invokeOnce();

    const response = await lookUp();

    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.error.code).toBe("provider_error");
    expect(body).toMatchObject({ invocation_id: INVOCATION_ID, replayed: true });
  });

  it("reports another owner's invocation as not found", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    await invokeOnce();
    db.invocations[0].agent_owner_id = "var_ownr_someoneelse0001";

    const response = await lookUp();

    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("not_found");
    expect(response.headers.get("X-Varis-Invocation-Id")).toBeNull();
  });

  it("reports an unknown invocation as not found", async () => {
    const response = await lookUp("var_invk_99999999999999");

    expect(response.status).toBe(404);
  });

  it("refuses a device token", async () => {
    const response = await lookUp(INVOCATION_ID, DEVICE_TOKEN);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden");
  });

  it("counts against the agent's invoke limit", async () => {
    rateLimit.allowed = false;

    const response = await lookUp();

    expect(response.status).toBe(429);
    expect(rateLimit.calls[0]!.name).toBe("invoke");
  });
});

describe("POST /api/v1/invocations headers", () => {
  it("names the invocation and echoes the idempotency key", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));

    const response = await invokeOnce();

    expect(response.headers.get("X-Varis-Invocation-Id")).toBe(INVOCATION_ID);
    expect(response.headers.get("Idempotency-Key")).toBe("idem-1");
  });

  it("sends neither when no invocation was created", async () => {
    db.balances[CONSUMER] = 0;

    const response = await invokeOnce();

    expect(response.status).toBe(402);
    expect(response.headers.get("X-Varis-Invocation-Id")).toBeNull();
    expect(response.headers.get("Idempotency-Key")).toBeNull();
  });
});
