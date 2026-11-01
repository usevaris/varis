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
  process.env.INVOCATION_DATA_KEY = Buffer.alloc(32, 1).toString("base64");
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
import { invokeResultToResponse } from "./errors";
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
    });
    const response = invokeResultToResponse(result);
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Varis-Request-Id")).toBe("var_req_test");
    expect(await response.json()).toEqual({
      invocation_id: "var_invk_00000000000001",
      output: { temp_c: 31 },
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

    expect(result).toMatchObject({ ok: true, replayed: true });
    expect(db.rpcCalls).toEqual(["find_invocation_by_key"]);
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
    db.rpcErrors.settle_invocation = { message: "deadlock detected", code: "40P01" };

    const result = await call();

    // The agent still gets the true outcome.
    expect(result.ok).toBe(true);
    expect(reportError).toHaveBeenCalledOnce();
    expect(reportError).toHaveBeenCalledWith(
      { message: "deadlock detected", code: "40P01" },
      {
        where: "ledger.settle_invocation",
        ownerId: CONSUMER,
        agentId: AGENT_ID,
        serviceId: SERVICE_ID,
        requestId: "var_req_test",
        invocationId: "var_invk_00000000000001",
      },
    );
  });
});
