import { beforeAll, describe, expect, it } from "vitest";
import { type OAuthRequest, readOAuthRequest, signOAuthRequest } from "./request";

const NOW = new Date("2026-10-17T12:00:00Z");

const REQUEST: OAuthRequest = {
  clientId: "https://claude.ai/oauth/claude-code-client-metadata",
  clientName: "Claude Code",
  redirectUri: "http://localhost:51234/callback",
  codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  resource: "https://api.usevaris.com/v1/mcp",
  state: "xyz",
  loopbackOnly: true,
};

beforeAll(() => {
  process.env.OAUTH_REQUEST_SECRET = "test-oauth-secret";
});

describe("signed authorisation requests", () => {
  it("round-trips every field while fresh", () => {
    const token = signOAuthRequest(REQUEST, NOW);
    expect(readOAuthRequest(token, NOW)).toEqual({ status: "valid", request: REQUEST });
  });

  it("keeps a missing state as null", () => {
    const token = signOAuthRequest({ ...REQUEST, state: null }, NOW);
    expect(readOAuthRequest(token, NOW)).toMatchObject({ request: { state: null } });
  });

  it("expires after 10 minutes", () => {
    const token = signOAuthRequest(REQUEST, NOW);
    expect(readOAuthRequest(token, new Date("2026-10-17T12:09:59Z")).status).toBe("valid");
    expect(readOAuthRequest(token, new Date("2026-10-17T12:10:00Z"))).toEqual({
      status: "expired",
    });
  });

  it("rejects a request whose redirect URI was swapped", () => {
    const token = signOAuthRequest(REQUEST, NOW);
    const [body, signature] = token.split(".");
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    payload.redirectUri = "https://evil.example/callback";
    const forged = Buffer.from(JSON.stringify(payload)).toString("base64url");

    expect(readOAuthRequest(`${forged}.${signature}`, NOW)).toEqual({ status: "invalid" });
  });

  it("rejects a request signed with another secret", () => {
    const token = signOAuthRequest(REQUEST, NOW);
    process.env.OAUTH_REQUEST_SECRET = "another-secret";
    try {
      expect(readOAuthRequest(token, NOW)).toEqual({ status: "invalid" });
    } finally {
      process.env.OAUTH_REQUEST_SECRET = "test-oauth-secret";
    }
  });

  it.each(["", "abc", "a.b.c", "!!!.???", "e30.e30"])("rejects %j", (token) => {
    expect(readOAuthRequest(token, NOW)).toEqual({ status: "invalid" });
  });
});
