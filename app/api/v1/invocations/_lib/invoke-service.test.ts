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

const reportError = vi.hoisted(() => vi.fn());
vi.mock("@/lib/error-reporting", () => ({ reportError }));

vi.mock("@/lib/gateway/endpoint-address", () => ({
  resolvesToPublicAddress: async () => true,
}));

import {
  AGENT_ID,
  chargeCredits,
  CONSUMER,
  db,
  FIRST_ACTION_GRANT_CREDITS,
  LIMITED_AGENT_ID,
  PRICE,
  resetDb,
  SERVICE_ID,
} from "@/test/fake-gateway-db";
import { clearValidatorCache } from "@/lib/gateway/validators";
import type { AgentActor } from "@/lib/supabase/gateway-actor";
import { invokeService } from "./invoke-service";
import { invokeResultToResponse, OUTPUT_NOT_KEPT_MESSAGE } from "./errors";
import { readFundingLink } from "@/lib/payments/funding-link";

const fetchMock = vi.fn();

const actor = (agentId = AGENT_ID): AgentActor => ({
  kind: "agent",
  agentId,
  ownerId: CONSUMER,
  credentialId: "var_cred_00000000000001",
});

function call(input: unknown = { city: "Lagos" }, agentId = AGENT_ID) {
  return invokeService({
    actor: actor(agentId),
    serviceId: SERVICE_ID,
    input,
    idempotencyKey: "idem-1",
    requestId: "var_req_test",
  });
}

beforeEach(() => {
  resetDb();
  clearValidatorCache();
  fetchMock.mockReset();
  reportError.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("invokeService", () => {
  it("returns the provider output on success, as the REST 200 body", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));

    const result = await call();

    expect(result).toEqual({
      ok: true,
      requestId: "var_req_test",
      invocationId: "var_invk_00000000000001",
      output: { temp_c: 31 },
      completedAt: db.invocations[0].completed_at,
    });
    const response = invokeResultToResponse(result);
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Varis-Request-Id")).toBe("var_req_test");
    expect(await response.json()).toEqual({
      invocation_id: "var_invk_00000000000001",
      status: "success",
      output: { temp_c: 31 },
      completed_at: db.invocations[0].completed_at,
      request_id: "var_req_test",
    });
  });

  it("grants an owner's first paid call, which then succeeds on retry", async () => {
    db.balances[CONSUMER] = 0;
    db.grantedOwners.clear();

    const first = await call();

    expect(first.ok).toBe(false);
    if (first.ok) return;
    expect(first.status).toBe(402);
    expect(first.error).toMatchObject({
      code: "insufficient_funds",
      granted_credits: FIRST_ACTION_GRANT_CREDITS,
      shortfall_credits: 0,
    });
    expect(first.error.message).toMatch(/^The available balance is too low/);
    expect(db.invocations).toHaveLength(0);

    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    const retry = await call();

    expect(retry.ok).toBe(true);
    expect(db.balances[CONSUMER]).toBe(
      FIRST_ACTION_GRANT_CREDITS - chargeCredits(PRICE),
    );
  });

  it("grants nothing when the grant can't cover the first call", async () => {
    db.balances[CONSUMER] = 0;
    db.grantedOwners.clear();
    db.services[0].price_credits = 30_000;

    const result = await call();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).not.toHaveProperty("granted_credits");
    expect(result.error.message).toBe("The balance does not cover this call.");
    expect(db.grantedOwners.has(CONSUMER)).toBe(false);
  });

  it("answers plainly when the grant fails, rather than failing the call", async () => {
    db.balances[CONSUMER] = 0;
    db.grantedOwners.clear();
    db.rpcErrors.grant_first_invocation_credits = { message: "boom" };

    const result = await call();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(402);
    expect(result.error).not.toHaveProperty("granted_credits");
    expect(reportError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "boom" }),
      expect.objectContaining({ where: "gateway.grant_first_invocation_credits" }),
    );
  });

  it("returns insufficient_funds with the shortfall and funding link, and writes no row", async () => {
    db.balances[CONSUMER] = 100;

    const result = await call();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(402);
    expect(result.error).toEqual({
      code: "insufficient_funds",
      message: "The balance does not cover this call.",
      shortfall_credits: chargeCredits(PRICE) - 100,
      funding_url: expect.stringMatching(/\/fund\/[\w-]+\.[\w-]+$/),
    });
    expect(db.invocations).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();

    // The link funds this agent's owner and remembers how short it was.
    const token = (result.error as { funding_url: string }).funding_url
      .split("/fund/")[1];
    expect(readFundingLink(token)).toMatchObject({
      status: "valid",
      link: { ownerId: CONSUMER, shortfallCredits: chargeCredits(PRICE) - 100 },
    });

    const response = invokeResultToResponse(result);
    expect(response.status).toBe(402);
    expect(await response.json()).toEqual({
      error: result.error,
      request_id: "var_req_test",
    });
  });

  it("returns 403 forbidden when a spend limit blocks the call", async () => {
    const result = await call({ city: "Lagos" }, LIMITED_AGENT_ID);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(403);
    expect(result.error).toEqual({
      code: "forbidden",
      message: "This call costs more than the agent's per-call limit allows.",
    });
    expect(db.invocations).toHaveLength(0);

    const response = invokeResultToResponse(result);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: result.error,
      request_id: "var_req_test",
    });
  });

  it("returns input_schema_violation with details, before any ledger call", async () => {
    const result = await call({ town: "Lagos" });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(400);
    expect(result.error.code).toBe("input_schema_violation");
    expect(result.error).toMatchObject({
      message: "input does not match the service's expected input schema.",
      details: expect.arrayContaining([
        expect.objectContaining({ message: expect.stringContaining("city") }),
      ]),
    });
    // Only the replay lookup, which runs before anything is checked.
    expect(db.rpcCalls).toEqual(["find_invocation_by_key"]);
    expect(fetchMock).not.toHaveBeenCalled();

    const response = invokeResultToResponse(result);
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("input_schema_violation");
    expect(body.error.details.length).toBeGreaterThan(0);
  });
});

describe("replays and conflicts", () => {
  it("rejects the same key with a different input, without calling the provider", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    await call({ city: "Lagos" });

    const result = await call({ city: "Abuja" });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(409);
    expect(result.error).toEqual({
      code: "conflict",
      message:
        "This idempotency key was already used for a different service or input.",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(db.invocations).toHaveLength(1);
  });

  it("replays the same input with its keys in another order", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    await call({ city: "Lagos", units: "metric" });

    const result = await call({ units: "metric", city: "Lagos" });

    expect(result).toMatchObject({ ok: true, replayed: true });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("replays a row without a stored hash for any input", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    await call({ city: "Lagos" });
    db.invocations[0].input_hash = null;

    const result = await call({ city: "Abuja" });

    expect(result).toMatchObject({ ok: true, replayed: true });
  });

  it("replays before the funding check: an empty balance still gets the outcome", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    await call();
    db.balances[CONSUMER] = 0;
    db.grantedOwners.add(CONSUMER);
    db.rpcCalls = [];

    const result = await call();

    expect(result).toMatchObject({
      ok: true,
      replayed: true,
      output: { temp_c: 31 },
    });
    expect(db.rpcCalls).toEqual([
      "find_invocation_by_key",
      "read_invocation_output",
    ]);
  });

  it("leaves no row when the hold loses a race, so a same-key retry starts clean", async () => {
    // The pre-check sees enough; the hold inside begin_invocation doesn't.
    db.rpcErrors.begin_invocation = {
      message: "insufficient_funds",
      details: "25",
    } as never;

    const first = await call();

    expect(first.ok).toBe(false);
    if (first.ok) return;
    expect(first.status).toBe(402);
    expect(first.error).toMatchObject({ shortfall_credits: 25 });
    expect(db.invocations).toHaveLength(0);

    delete db.rpcErrors.begin_invocation;
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    const retry = await call();

    expect(retry).toMatchObject({ ok: true, output: { temp_c: 31 } });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe("stored outputs", () => {
  it("stores a successful output encrypted and returns it on a same-key replay", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    await call();

    const stored = db.outputs["var_invk_00000000000001"];
    expect(stored.ciphertext).not.toContain("temp_c");

    const replay = await call();

    expect(replay).toEqual({
      ok: true,
      requestId: "var_req_test",
      invocationId: "var_invk_00000000000001",
      completedAt: db.invocations[0].completed_at,
      replayed: true,
      outputKept: true,
      output: { temp_c: 31 },
    });
    expect(fetchMock).toHaveBeenCalledOnce();

    const body = await invokeResultToResponse(replay).json();
    expect(body).toMatchObject({
      status: "success",
      replayed: true,
      output: { temp_c: 31 },
    });
  });

  it("fails an output over 4 MB as output_too_large, and refunds", async () => {
    const large = { temp_c: 31, padding: "x".repeat(4 * 1024 * 1024) };
    fetchMock.mockResolvedValueOnce(Response.json(large));
    const before = db.balances[CONSUMER];

    const result = await call();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(502);
    expect(result.error.code).toBe("provider_error");
    expect(db.invocations[0].failure_reason).toBe("output_too_large");
    expect(db.balances[CONSUMER]).toBe(before);
    expect(db.outputs).toEqual({});
  });

  it("says a success from before output storage wasn't kept", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    await call();
    db.invocations[0].output_stored = false;
    db.outputs = {};

    const replay = await call();

    expect(replay).toMatchObject({ ok: true, replayed: true, outputKept: false });
    expect(await invokeResultToResponse(replay).json()).toMatchObject({
      status: "success",
      message: OUTPUT_NOT_KEPT_MESSAGE,
    });
  });

  it("keeps a sync output for an hour, since the response was its first read", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    const before = Date.now();

    await call();

    const stored = db.outputs["var_invk_00000000000001"];
    expect(stored.read_at).not.toBeNull();
    expect(stored.expires_at).toBeGreaterThanOrEqual(before + 3_600_000);
    expect(stored.expires_at).toBeLessThanOrEqual(Date.now() + 3_600_000);
  });

  it("answers 410 output_burnt once the stored output is gone", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    await call();
    const completedAt = db.invocations[0].completed_at as string;
    // An hour after its first read.
    db.outputs["var_invk_00000000000001"].expires_at = Date.now() - 1;

    const replay = await call();

    expect(replay.ok).toBe(false);
    if (replay.ok) return;
    expect(replay.status).toBe(410);
    expect(replay.error.code).toBe("output_burnt");
    expect(replay.error.message).toContain(completedAt);
    expect(replay.completedAt).toBe(completedAt);

    const response = invokeResultToResponse(replay);
    expect(response.status).toBe(410);
    expect(await response.json()).toMatchObject({
      error: { code: "output_burnt" },
      completed_at: completedAt,
      replayed: true,
    });
  });

  it("doesn't store a failed call's output or charge for it", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ wrong: true }));
    const before = db.balances[CONSUMER];

    await call();

    expect(db.outputs).toEqual({});
    expect(db.balances[CONSUMER]).toBe(before);
  });

  it("leaves the call running when the provider accepted it before answering", async () => {
    // A `started` notification lands while the gateway waits (WP5 records
    // it; here the row is marked by hand). The route's 200 isn't the result.
    fetchMock.mockImplementationOnce(async () => {
      db.invocations[0].provider_accepted_at = new Date().toISOString();
      return Response.json({ queued: true, temp_c: 0 });
    });
    const before = db.balances[CONSUMER];

    const result = await call();

    expect(db.invocations[0].status).toBe("processing");
    expect(db.outputs).toEqual({});
    // Still held: neither settled nor refunded until the call really ends.
    expect(db.balances[CONSUMER]).toBe(before - chargeCredits(PRICE));
    expect(result).toMatchObject({ ok: true, inProgress: true });
    expect(result).not.toHaveProperty("replayed");
  });
});

describe("gateway_error", () => {
  it("fails a call the gateway couldn't send, refunds it, and blames Varis", async () => {
    // A declared GET field that accepts any value, given an object: it passes
    // the schema but can't be flattened into a query string, so callProvider
    // throws before any request leaves.
    db.services[0].method = "GET";
    db.services[0].input_schema = { type: "object", properties: { city: {} } };
    db.services[0].content_hash = "hash-any-city";
    const before = db.balances[CONSUMER];

    const result = await call({ city: { nested: true } });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(500);
    expect(result.error).toEqual({
      code: "internal_error",
      message:
        "Something went wrong on Varis's side before the provider was called. You weren't charged.",
    });
    expect(result.invocationId).toBe("var_invk_00000000000001");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.invocations[0]).toMatchObject({
      status: "failed",
      failure_reason: "gateway_error",
    });
    expect(db.balances[CONSUMER]).toBe(before);
    expect(reportError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ where: "gateway.sign_request" }),
    );
  });
});

describe("error reporting", () => {
  it("doesn't report a provider timeout: it is the provider's failure", async () => {
    fetchMock.mockRejectedValueOnce(
      Object.assign(new Error("The operation timed out."), { name: "TimeoutError" }),
    );

    const result = await call();

    expect(result.ok).toBe(false);
    expect(db.invocations[0].failure_reason).toBe("timeout");
    expect(reportError).not.toHaveBeenCalled();
  });

  it("reports a ledger RPC failure, with the invocation's IDs", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    db.rpcErrors.finish_invocation = { message: "deadlock detected", code: "40P01" };

    const result = await call();

    // The agent still gets the true outcome.
    expect(result.ok).toBe(true);
    expect(reportError).toHaveBeenCalledOnce();
    expect(reportError).toHaveBeenCalledWith(
      { message: "deadlock detected", code: "40P01" },
      {
        where: "gateway.finish_invocation",
        ownerId: CONSUMER,
        agentId: AGENT_ID,
        serviceId: SERVICE_ID,
        requestId: "var_req_test",
        invocationId: "var_invk_00000000000001",
      },
    );
  });
});

describe("accepted calls", () => {
  const started = (body: Record<string, unknown> = {}) =>
    fetchMock.mockResolvedValueOnce(
      Response.json({ status: "started", ...body }, { status: 202 }),
    );

  it("sends the provider the invocation id and its notification token", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));

    await call();

    const headers = fetchMock.mock.calls[0][1].headers;
    expect(headers["X-Varis-Invocation-Id"]).toBe("var_invk_00000000000001");
    expect(headers["X-Varis-Notification-Token"])
      .toBe(db.notificationTokens["var_invk_00000000000001"]);
  });

  it("answers 202 started with in progress, and keeps the hold", async () => {
    started({ eta_seconds: 600, message: "Queued for rendering" });
    const before = db.balances[CONSUMER];

    const result = await call();

    expect(result).toMatchObject({
      ok: true,
      inProgress: true,
      invocationId: "var_invk_00000000000001",
      progress: { accepted: true, providerMessage: "Queued for rendering" },
    });
    expect(result).not.toHaveProperty("replayed");
    expect(db.invocations[0]).toMatchObject({ status: "processing" });
    expect(db.invocations[0].provider_accepted_at).not.toBeNull();
    expect(db.rpcCalls).not.toContain("finish_invocation");
    // Held, neither settled nor refunded, until the call ends.
    expect(db.balances[CONSUMER]).toBe(before - chargeCredits(PRICE));

    const response = invokeResultToResponse(result);
    expect(response.status).toBe(202);
    expect(response.headers.get("Retry-After")).toBe("30");
    const body = await response.json();
    expect(body).toMatchObject({
      invocation_id: "var_invk_00000000000001",
      status: "in_progress",
      provider_message: "Queued for rendering",
      eta_in: "about 10 minutes",
      progress_percent: null,
      retry_after_seconds: 30,
    });
    expect(body.instruction).toContain("Retry POST /v1/invocations");
  });

  it("drops an invalid ETA and cuts a long message, without failing the call", async () => {
    started({ eta_seconds: 90_000, message: "x".repeat(200) });

    await call();

    expect(db.invocations[0].estimated_completion_at).toBeNull();
    expect(db.invocations[0].provider_message).toHaveLength(160);
  });

  it("fails a 202 without status started as provider_error", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ queued: true }, { status: 202 }));
    const before = db.balances[CONSUMER];

    const result = await call();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("provider_error");
    expect(db.invocations[0].failure_reason).toBe("provider_error");
    expect(db.balances[CONSUMER]).toBe(before);
  });

  it("returns the recorded outcome when the call finished before it was accepted", async () => {
    fetchMock.mockImplementationOnce(async () => {
      Object.assign(db.invocations[0], {
        status: "failed",
        failure_reason: "provider_error",
        completed_at: new Date().toISOString(),
      });
      return Response.json({ status: "started" }, { status: 202 });
    });

    const result = await call();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("provider_error");
  });

  it("answers a same-key retry of a running call with its progress", async () => {
    started({ eta_seconds: 600, message: "Queued" });
    await call();

    const retry = await call();

    expect(retry).toMatchObject({
      ok: true,
      inProgress: true,
      replayed: true,
      progress: { accepted: true, providerMessage: "Queued" },
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("fails an accepted call whose route then answers non-2xx, and refunds it", async () => {
    fetchMock.mockImplementationOnce(async () => {
      db.invocations[0].provider_accepted_at = new Date().toISOString();
      return new Response("boom", { status: 500 });
    });
    const before = db.balances[CONSUMER];

    const result = await call();

    expect(result.ok).toBe(false);
    expect(db.invocations[0]).toMatchObject({
      status: "failed",
      failure_reason: "provider_error",
    });
    expect(db.balances[CONSUMER]).toBe(before);
  });

  it("keeps an accepted call running when its route doesn't answer in time", async () => {
    fetchMock.mockImplementationOnce(async () => {
      db.invocations[0].provider_accepted_at = new Date().toISOString();
      throw Object.assign(new Error("The operation timed out."), {
        name: "TimeoutError",
      });
    });

    const result = await call();

    expect(result).toMatchObject({ ok: true, inProgress: true });
    expect(db.invocations[0].status).toBe("processing");
  });

  it("doesn't call the provider without a notification token, and refunds", async () => {
    db.rpcErrors.issue_invocation_notification_token = { message: "boom" };
    const before = db.balances[CONSUMER];

    const result = await call();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(500);
    expect(db.invocations[0].failure_reason).toBe("gateway_error");
    expect(db.balances[CONSUMER]).toBe(before);
    expect(reportError).toHaveBeenCalledWith(
      { message: "boom" },
      expect.objectContaining({ where: "gateway.issue_invocation_notification_token" }),
    );
  });
});
