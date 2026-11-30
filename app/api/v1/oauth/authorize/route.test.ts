import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({
  result: null as unknown,
  calls: [] as string[],
}));

vi.mock("@/lib/oauth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/oauth/client")>()),
  fetchClientMetadata: async (clientId: string) => {
    client.calls.push(clientId);
    return client.result;
  },
}));

vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  hitRateLimit: (await import("@/test/fake-rate-limit")).fakeHitRateLimit,
}));

import { GET } from "./route";
import { MCP_RESOURCE_URL, OAUTH_ISSUER } from "@/lib/constants";
import { readOAuthRequest } from "@/lib/oauth/request";
import { rateLimit, resetRateLimit } from "@/test/fake-rate-limit";

const CLIENT_ID = "https://claude.ai/oauth/claude-code-client-metadata";
const REDIRECT = "http://localhost:51234/callback";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

const VALID = {
  response_type: "code",
  client_id: CLIENT_ID,
  redirect_uri: REDIRECT,
  code_challenge: CHALLENGE,
  code_challenge_method: "S256",
  resource: MCP_RESOURCE_URL,
  state: "st-123",
  scope: "offline_access",
};

function authorise(params: Record<string, string | undefined>) {
  const url = new URL("http://localhost/api/v1/oauth/authorize");
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) url.searchParams.set(k, v);
  }
  return GET(new Request(url));
}

function location(response: Response): URL {
  return new URL(response.headers.get("Location")!);
}

beforeEach(() => {
  process.env.OAUTH_REQUEST_SECRET = "test-oauth-secret";
  resetRateLimit();
  client.calls = [];
  client.result = {
    ok: true,
    metadata: {
      clientId: CLIENT_ID,
      clientName: "Claude Code",
      redirectUris: ["http://localhost/callback", "http://127.0.0.1/callback"],
    },
  };
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("GET /v1/oauth/authorize", () => {
  it("signs a valid request and sends it to the consent screen", async () => {
    const response = await authorise(VALID);

    expect(response.status).toBe(302);
    const to = location(response);
    expect(to.pathname).toBe("/a/authorisation/agent");

    const read = readOAuthRequest(to.searchParams.get("request")!);
    expect(read).toEqual({
      status: "valid",
      request: {
        clientId: CLIENT_ID,
        clientName: "Claude Code",
        redirectUri: REDIRECT,
        codeChallenge: CHALLENGE,
        resource: MCP_RESOURCE_URL,
        state: "st-123",
        loopbackOnly: true,
      },
    });
  });

  it("logs the path and status, never the state or challenge", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await authorise(VALID);
    const logged = JSON.stringify(info.mock.calls);
    expect(logged).toContain("/v1/oauth/authorize");
    expect(logged).not.toContain("st-123");
    expect(logged).not.toContain(CHALLENGE);
  });

  describe("before the redirect URI is trusted", () => {
    it("shows a page for a missing client_id", async () => {
      const response = await authorise({ ...VALID, client_id: undefined });
      expect(response.status).toBe(400);
      expect(response.headers.get("Location")).toBeNull();
      expect(client.calls).toEqual([]);
    });

    it("shows a page for a client whose metadata fails", async () => {
      client.result = { ok: false, error: "client_id points at a private address." };
      const response = await authorise(VALID);
      expect(response.status).toBe(400);
      expect(response.headers.get("Location")).toBeNull();
      expect(await response.text()).toContain("private address");
    });

    it.each([
      ["missing", undefined],
      ["unregistered", "https://evil.example/callback"],
      ["on another loopback path", "http://localhost:51234/steal"],
    ])("shows a page for a redirect URI that is %s", async (_label, redirectUri) => {
      const response = await authorise({ ...VALID, redirect_uri: redirectUri });
      expect(response.status).toBe(400);
      expect(response.headers.get("Location")).toBeNull();
    });

    it("answers 429 as a page past the per-IP limit, before fetching metadata", async () => {
      rateLimit.allowed = false;
      const response = await authorise(VALID);
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBe("30");
      expect(response.headers.get("Location")).toBeNull();
      expect(client.calls).toEqual([]);
      expect(rateLimit.calls[0]!.name).toBe("oauthAuthorise");
    });
  });

  describe("after the redirect URI is trusted", () => {
    it.each([
      ["response_type", { response_type: "token" }, "unsupported_response_type"],
      ["a missing challenge", { code_challenge: undefined }, "invalid_request"],
      ["a malformed challenge", { code_challenge: "short" }, "invalid_request"],
      ["the plain method", { code_challenge_method: "plain" }, "invalid_request"],
      ["a missing method", { code_challenge_method: undefined }, "invalid_request"],
      ["another resource", { resource: "https://api.usevaris.com/v1/invoke" }, "invalid_target"],
      ["a missing resource", { resource: undefined }, "invalid_target"],
    ])("sends %s back as an error with state and iss", async (_label, patch, error) => {
      const response = await authorise({ ...VALID, ...patch });

      expect(response.status).toBe(302);
      const to = location(response);
      expect(`${to.origin}${to.pathname}`).toBe(REDIRECT);
      expect(to.searchParams.get("error")).toBe(error);
      expect(to.searchParams.get("state")).toBe("st-123");
      expect(to.searchParams.get("iss")).toBe(OAUTH_ISSUER);
    });

    it("omits state from an error when the client sent none", async () => {
      const response = await authorise({ ...VALID, state: undefined, response_type: "token" });
      expect(location(response).searchParams.has("state")).toBe(false);
    });
  });
});
