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
  chargeCredits,
  CONSUMER,
  db,
  PRICE,
  resetDb,
  SERVICE_ID,
} from "@/test/fake-gateway-db";
import { clearValidatorCache } from "@/lib/gateway/validators";
import { rateLimit, resetRateLimit } from "@/test/fake-rate-limit";
import { POST as invoke } from "@/app/api/v1/invocations/route";
import { GET as lookUp } from "../route";
import { POST } from "./route";

const INVOCATION_ID = "var_invk_00000000000001";
const fetchMock = vi.fn();

/** Starts a call the provider accepts with `202 started`. */
async function startAcceptedCall() {
  fetchMock.mockResolvedValueOnce(
    Response.json({ status: "started" }, { status: 202 }),
  );
  await invoke(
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

function notify(
  body: unknown,
  token: string | null = db.notificationTokens[INVOCATION_ID],
  invocationId = INVOCATION_ID,
) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return POST(
    new Request(
      `http://localhost/api/v1/invocations/${invocationId}/notifications`,
      {
        method: "POST",
        headers,
        body: typeof body === "string" ? body : JSON.stringify(body),
      },
    ),
    { params: Promise.resolve({ invocation_id: invocationId }) },
  );
}

/** What the agent sees when it looks the invocation up. */
async function agentView() {
  const response = await lookUp(
    new Request(`http://localhost/api/v1/invocations/${INVOCATION_ID}`, {
      headers: { Authorization: `Bearer ${AGENT_KEY}` },
    }),
    { params: Promise.resolve({ invocation_id: INVOCATION_ID }) },
  );
  return { status: response.status, body: await response.json() };
}

beforeEach(async () => {
  resetRateLimit();
  resetDb();
  clearValidatorCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  await startAcceptedCall();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/v1/invocations/{invocation_id}/notifications", () => {
  describe("authentication", () => {
    it.each([
      ["no token", null],
      ["a token that isn't a notification token", AGENT_KEY],
      ["a wrong notification token", "var_nt_" + "x".repeat(40)],
    ])("refuses %s with 401 and continue false", async (_label, token) => {
      const response = await notify({ status: "running" }, token);

      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({
        continue: false,
        error: { code: "unauthorized" },
      });
    });

    it("refuses an expired token", async () => {
      const token = db.notificationTokens[INVOCATION_ID];
      delete db.notificationTokens[INVOCATION_ID];

      const response = await notify({ status: "running" }, token);

      expect(response.status).toBe(401);
    });

    it("refuses a token for another invocation", async () => {
      const response = await notify(
        { status: "running" },
        db.notificationTokens[INVOCATION_ID],
        "var_invk_00000000000002",
      );

      expect(response.status).toBe(401);
    });
  });

  it("answers 429 with continue true past the invocation's limit", async () => {
    rateLimit.allowed = false;

    const response = await notify({ status: "running" });

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("30");
    expect(await response.json()).toMatchObject({ continue: true });
    expect(rateLimit.calls.at(-1)).toMatchObject({
      name: "notification",
      subject: INVOCATION_ID,
    });
  });

  it.each([
    ["not JSON", "{"],
    ["an unknown status", { status: "paused" }],
    ["progress over 100", { status: "running", progress_percent: 101 }],
    ["an ETA past 24 hours", { status: "running", eta_seconds: 86_401 }],
    ["completed without a result", { status: "completed" }],
  ])("answers 400 with continue true for %s", async (_label, body) => {
    const response = await notify(body);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      continue: true,
      error: { code: "invalid_request" },
    });
  });

  describe("running", () => {
    it("records progress, which the agent then sees", async () => {
      const response = await notify({
        status: "running",
        progress_percent: 40,
        eta_seconds: 600,
        message: "Rendering frame 400 of 1000",
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ continue: true });
      const view = await agentView();
      expect(view.status).toBe(202);
      expect(view.body).toMatchObject({
        status: "in_progress",
        progress_percent: 40,
        eta_in: "about 10 minutes",
        provider_message: "Rendering frame 400 of 1000",
      });
    });

    it("cuts a long message to 160 characters", async () => {
      await notify({ status: "running", message: "x".repeat(200) });

      expect(db.invocations[0].provider_message).toHaveLength(160);
    });

    it("tells a provider whose call already failed to stop, and why", async () => {
      Object.assign(db.invocations[0], {
        status: "failed",
        failure_reason: "provider_stopped_reporting",
        completed_at: new Date().toISOString(),
      });

      const response = await notify({ status: "running" });

      expect(response.status).toBe(410);
      expect(await response.json()).toMatchObject({
        continue: false,
        error: {
          code: "provider_error",
          failure_reason: "provider_stopped_reporting",
        },
      });
    });
  });

  describe("started", () => {
    it("accepts a call the gateway is still waiting on (D26)", async () => {
      resetDb();
      fetchMock.mockImplementationOnce(async () => {
        const response = await notify({ status: "started", message: "Queued" });
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ continue: true });
        // The route's own answer, which no longer counts.
        return Response.json({ queued: true });
      });

      await invoke(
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

      expect(db.invocations[0]).toMatchObject({
        status: "processing",
        provider_message: "Queued",
      });
      expect(db.invocations[0].provider_accepted_at).not.toBeNull();
    });

    it("counts as running once the call is accepted", async () => {
      const response = await notify({ status: "started", message: "Still going" });

      expect(response.status).toBe(200);
      expect(db.invocations[0].provider_message).toBe("Still going");
    });
  });

  describe("completed", () => {
    it("settles the call and stores the output for the agent", async () => {
      const held = db.balances[CONSUMER];

      const response = await notify({ status: "completed", result: { temp_c: 31 } });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ continue: false });
      expect(db.invocations[0].status).toBe("success");
      // Settled from the hold: nothing more is taken, nothing returned.
      expect(db.balances[CONSUMER]).toBe(held);
      const view = await agentView();
      expect(view.status).toBe(200);
      expect(view.body).toMatchObject({
        status: "success",
        replayed: true,
        output: { temp_c: 31 },
      });
    });

    it("keeps an unread output for 24 hours", async () => {
      await notify({ status: "completed", result: { temp_c: 31 } });

      const output = db.outputs[INVOCATION_ID];
      expect(output.read_at).toBeNull();
      expect(output.expires_at - Date.now()).toBeGreaterThan(23 * 3_600_000);
    });

    it("answers a duplicate with 200 and continue false, and changes nothing", async () => {
      await notify({ status: "completed", result: { temp_c: 31 } });
      const balance = db.balances[CONSUMER];

      const response = await notify({ status: "completed", result: { temp_c: 99 } });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ continue: false });
      expect(db.balances[CONSUMER]).toBe(balance);
      expect((await agentView()).body.output).toEqual({ temp_c: 31 });
    });

    it("fails a result that breaks the output schema with 422, and refunds", async () => {
      const held = db.balances[CONSUMER];

      const response = await notify({ status: "completed", result: { temp_c: "hot" } });

      expect(response.status).toBe(422);
      const body = await response.json();
      expect(body).toMatchObject({ continue: false, error: { code: "schema_violation" } });
      expect(body.error.details.length).toBeGreaterThan(0);
      expect(db.invocations[0]).toMatchObject({
        status: "failed",
        failure_reason: "schema_violation",
      });
      expect(db.balances[CONSUMER]).toBe(held + chargeCredits(PRICE));
    });

    it("fails a result over 4 MB with 413 and output_too_large, and refunds", async () => {
      const held = db.balances[CONSUMER];

      const response = await notify({
        status: "completed",
        result: { temp_c: 31, padding: "x".repeat(4 * 1024 * 1024) },
      });

      expect(response.status).toBe(413);
      expect(await response.json()).toMatchObject({
        continue: false,
        error: { code: "provider_error", failure_reason: "output_too_large" },
      });
      expect(db.invocations[0].failure_reason).toBe("output_too_large");
      expect(db.balances[CONSUMER]).toBe(held + chargeCredits(PRICE));
    });

    it("asks the SDK to retry when Varis can't record it", async () => {
      db.rpcErrors.finish_invocation = { message: "deadlock detected" };

      const response = await notify({ status: "completed", result: { temp_c: 31 } });

      expect(response.status).toBe(500);
      expect(await response.json()).toMatchObject({ continue: true });
      expect(db.invocations[0].status).toBe("processing");
    });
  });

  describe("failed", () => {
    it("fails the call as provider_error and refunds", async () => {
      const held = db.balances[CONSUMER];

      const response = await notify({ status: "failed", message: "Out of GPU memory" });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ continue: false });
      expect(db.invocations[0]).toMatchObject({
        status: "failed",
        failure_reason: "provider_error",
      });
      expect(db.balances[CONSUMER]).toBe(held + chargeCredits(PRICE));
      expect((await agentView()).status).toBe(502);
    });

    it("fails the call as output_too_large when the SDK says the result is too large", async () => {
      const held = db.balances[CONSUMER];

      const response = await notify({ status: "failed", reason: "output_too_large" });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ continue: false });
      expect(db.invocations[0].failure_reason).toBe("output_too_large");
      expect(db.balances[CONSUMER]).toBe(held + chargeCredits(PRICE));
    });

    it("refuses any other reason", async () => {
      const response = await notify({ status: "failed", reason: "timeout" });

      expect(response.status).toBe(400);
      expect(db.invocations[0].status).toBe("processing");
    });

    it("answers a report on a call that already succeeded with 200 and continue false", async () => {
      await notify({ status: "completed", result: { temp_c: 31 } });

      const response = await notify({ status: "failed" });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ continue: false });
      expect(db.invocations[0].status).toBe("success");
    });
  });
});
