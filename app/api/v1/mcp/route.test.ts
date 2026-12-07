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

import {
  AGENT_KEY,
  chargeCredits,
  CONSUMER,
  db,
  DEVICE_TOKEN,
  EXPIRED_OAUTH_TOKEN,
  OAUTH_TOKEN,
  PRICE,
  resetDb,
  REVOKED_AGENT_KEY,
  SERVICE_ID,
} from "@/test/fake-gateway-db";
import { clearValidatorCache } from "@/lib/gateway/validators";
import { POST } from "./route";
import { rateLimit, resetRateLimit } from "@/test/fake-rate-limit";
import { MCP_RESOURCE_METADATA_URL } from "@/lib/constants";

const fetchMock = vi.fn();

function rpc(
  method: string,
  params: Record<string, unknown> = {},
  token: string | null = AGENT_KEY,
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return POST(
    new Request("http://localhost/api/v1/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
  );
}

/** The JSON-RPC result, from a JSON body or the first SSE data line. */
async function resultOf(response: Response) {
  const text = await response.text();
  const json = response.headers.get("content-type")?.includes("event-stream")
    ? text.split("\n").find((line) => line.startsWith("data: "))!.slice(6)
    : text;
  return JSON.parse(json).result;
}

async function callTool(name: string, args: Record<string, unknown>) {
  const response = await rpc("tools/call", { name, arguments: args });
  expect(response.status).toBe(200);
  const result = await resultOf(response);
  return { result, body: JSON.parse(result.content[0].text) };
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

describe("POST /api/v1/mcp", () => {
  it("answers 429 with Retry-After past the agent's limit", async () => {
    rateLimit.allowed = false;
    const response = await rpc("tools/list");
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("30");
    expect((await response.json()).error.code).toBe("rate_limited");
    expect(rateLimit.calls[0]!.name).toBe("mcp");
  });

  describe("authentication", () => {
    it.each([
      ["no token", null],
      ["a device token", DEVICE_TOKEN],
      ["a revoked agent key", REVOKED_AGENT_KEY],
      ["an unknown token", "var_ak_" + "z".repeat(40)],
      ["an expired OAuth token", EXPIRED_OAUTH_TOKEN],
    ])("returns 401 for %s", async (_label, token) => {
      const response = await rpc("tools/list", {}, token);

      expect(response.status).toBe(401);
      const body = await response.json();
      expect(body.error.code).toBe("unauthorized");
    });

    it("challenges a request with no token to start OAuth", async () => {
      const response = await rpc("tools/list", {}, null);

      expect(response.headers.get("WWW-Authenticate")).toBe(
        `Bearer resource_metadata="${MCP_RESOURCE_METADATA_URL}"`,
      );
    });

    it("adds invalid_token when a token was sent and failed", async () => {
      const response = await rpc("tools/list", {}, EXPIRED_OAUTH_TOKEN);

      expect(response.headers.get("WWW-Authenticate")).toBe(
        `Bearer resource_metadata="${MCP_RESOURCE_METADATA_URL}", error="invalid_token"`,
      );
    });

    it("accepts an OAuth access token", async () => {
      const result = await resultOf(await rpc("tools/list", {}, OAUTH_TOKEN));
      expect(result.tools).toHaveLength(7);
    });
  });

  it("lists exactly the service and skill tools", async () => {
    const result = await resultOf(await rpc("tools/list"));

    expect(result.tools.map((t: { name: string }) => t.name).sort()).toEqual([
      "find_skill",
      "get_invocation",
      "get_skill",
      "invoke_service",
      "report_skill",
      "review_skill",
      "search_services",
    ]);
  });

  // Anthropic's connector directory rejects a tool without a title and a
  // safety hint; every tool sets all four hints so no client has to guess.
  it("gives every tool a title and all four annotation hints", async () => {
    const result = await resultOf(await rpc("tools/list"));

    for (const tool of result.tools) {
      expect(tool.title, tool.name).toEqual(expect.any(String));
      expect(tool.annotations, tool.name).toEqual({
        readOnlyHint: expect.any(Boolean),
        destructiveHint: expect.any(Boolean),
        idempotentHint: expect.any(Boolean),
        openWorldHint: expect.any(Boolean),
      });
    }
  });

  it("search_services returns what a model needs to build a call", async () => {
    const { result, body } = await callTool("search_services", {
      query: "weather",
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(body);
    expect(body.services).toEqual([{
      id: SERVICE_ID,
      name: "Weather",
      description: "Current weather for a city.",
      instructions: "Pass the city's full name, not a code.",
      // 5 cents plus the 2.5% buyer fee, rounded down: what the hold takes.
      price_usd: "0.0512",
      categories: ["weather"],
      input_schema: db.services[0].input_schema,
      output_schema: db.services[0].output_schema,
    }]);
  });

  it("invoke_service returns the provider output", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));

    const { result, body } = await callTool("invoke_service", {
      service_id: SERVICE_ID,
      input: { city: "Lagos" },
      idempotency_key: "idem-1",
    });

    expect(result.isError).toBeFalsy();
    expect(body).toMatchObject({
      output: { temp_c: 31 },
      invocation_id: "var_invk_00000000000001",
      idempotency_key: "idem-1",
    });
  });

  it("invoke_service returns the stored output again on a same-key retry", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    const args = {
      service_id: SERVICE_ID,
      input: { city: "Lagos" },
      idempotency_key: "idem-1",
    };
    await callTool("invoke_service", args);

    const { result, body } = await callTool("invoke_service", args);

    expect(result.isError).toBeFalsy();
    expect(body).toMatchObject({
      status: "success",
      replayed: true,
      output: { temp_c: 31 },
      invocation_id: "var_invk_00000000000001",
      idempotency_key: "idem-1",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("get_invocation returns an earlier invocation's output without charging", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    await callTool("invoke_service", {
      service_id: SERVICE_ID,
      input: { city: "Lagos" },
      idempotency_key: "idem-1",
    });
    const before = db.balances[CONSUMER];

    const { result, body } = await callTool("get_invocation", {
      invocation_id: "var_invk_00000000000001",
    });

    expect(result.isError).toBeFalsy();
    expect(body).toMatchObject({
      status: "success",
      replayed: true,
      output: { temp_c: 31 },
      invocation_id: "var_invk_00000000000001",
    });
    expect(body).not.toHaveProperty("idempotency_key");
    expect(db.balances[CONSUMER]).toBe(before);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("reports a running invocation as in progress, not as an error", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ status: "started", eta_seconds: 600 }, { status: 202 }),
    );

    const { result, body } = await callTool("invoke_service", {
      service_id: SERVICE_ID,
      input: { city: "Lagos" },
      idempotency_key: "idem-1",
    });

    expect(result.isError).toBeFalsy();
    expect(body).toMatchObject({
      status: "in_progress",
      eta_in: "about 10 minutes",
      retry_after_seconds: 30,
      invocation_id: "var_invk_00000000000001",
      idempotency_key: "idem-1",
    });
    expect(body.instruction).toContain("Call get_invocation");

    const { body: later } = await callTool("get_invocation", {
      invocation_id: "var_invk_00000000000001",
    });
    expect(later).toMatchObject({ status: "in_progress", replayed: true });
  });

  it("get_invocation reports another owner's invocation as not found", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));
    await callTool("invoke_service", {
      service_id: SERVICE_ID,
      input: { city: "Lagos" },
      idempotency_key: "idem-1",
    });
    db.invocations[0].agent_owner_id = "var_ownr_someoneelse0001";

    const { result, body } = await callTool("get_invocation", {
      invocation_id: "var_invk_00000000000001",
    });

    expect(result.isError).toBe(true);
    expect(body.error.code).toBe("not_found");
  });

  it("invoke_service generates an idempotency key when none is given", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ temp_c: 31 }));

    const { body } = await callTool("invoke_service", {
      service_id: SERVICE_ID,
      input: { city: "Lagos" },
    });

    expect(body.idempotency_key).toMatch(/^[0-9a-f-]{36}$/);
    expect(db.invocations[0].idempotency_key).toBe(body.idempotency_key);
  });

  it("invoke_service reports insufficient funds as a tool error with the shortfall and link", async () => {
    db.balances[CONSUMER] = 100;

    const { result, body } = await callTool("invoke_service", {
      service_id: SERVICE_ID,
      input: { city: "Lagos" },
      idempotency_key: "idem-1",
    });

    expect(result.isError).toBe(true);
    expect(body.error).toEqual({
      code: "insufficient_funds",
      message: "The balance does not cover this call.",
      shortfall_credits: chargeCredits(PRICE) - 100,
      funding_url: expect.stringMatching(/\/fund\/[\w-]+\.[\w-]+$/),
    });
    expect(body.idempotency_key).toBe("idem-1");
  });

  it("invoke_service tells the agent to retry when its first paid call earned a grant", async () => {
    db.balances[CONSUMER] = 0;
    db.grantedOwners.clear();

    const { result, body } = await callTool("invoke_service", {
      service_id: SERVICE_ID,
      input: { city: "Lagos" },
      idempotency_key: "idem-1",
    });

    expect(result.isError).toBe(true);
    expect(body.error).toMatchObject({
      code: "insufficient_funds",
      granted_credits: 20_000,
      shortfall_credits: 0,
    });
    expect(body.error.message).toContain("Retry this invocation");
    expect(body.idempotency_key).toBe("idem-1");
  });

  it("invoke_service reports an input schema violation as a tool error", async () => {
    const { result, body } = await callTool("invoke_service", {
      service_id: SERVICE_ID,
      input: { town: "Lagos" },
    });

    expect(result.isError).toBe(true);
    expect(body.error.code).toBe("input_schema_violation");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("invoke_service treats a missing input as {}", async () => {
    const { result, body } = await callTool("invoke_service", {
      service_id: SERVICE_ID,
    });

    // {} is still validated, so the required city is reported.
    expect(result.isError).toBe(true);
    expect(body.error.code).toBe("input_schema_violation");
  });
});
