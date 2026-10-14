import { afterEach, describe, expect, it, vi } from "vitest";

// IS_LOCAL_DEV is read once, at import, so each case imports afresh.
async function constantsUnder(nodeEnv: string) {
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.resetModules();
  return import("./constants");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("OAuth URLs", () => {
  it("point at the API host in production", async () => {
    const c = await constantsUnder("production");

    expect(c.OAUTH_ISSUER).toBe("https://api.usevaris.com");
    expect(c.MCP_RESOURCE_URL).toBe("https://api.usevaris.com/v1/mcp");
    expect(c.OAUTH_AUTHORIZATION_ENDPOINT).toBe("https://api.usevaris.com/v1/oauth/authorize");
    expect(c.OAUTH_TOKEN_ENDPOINT).toBe("https://api.usevaris.com/v1/oauth/token");
    expect(c.MCP_RESOURCE_METADATA_URL).toBe(
      "https://api.usevaris.com/.well-known/oauth-protected-resource/v1/mcp",
    );
  });

  it("point at the local app's file paths under next dev", async () => {
    const c = await constantsUnder("development");

    expect(c.OAUTH_ISSUER).toBe("http://localhost:3000");
    expect(c.MCP_RESOURCE_URL).toBe("http://localhost:3000/api/v1/mcp");
    expect(c.OAUTH_AUTHORIZATION_ENDPOINT).toBe("http://localhost:3000/api/v1/oauth/authorize");
    expect(c.OAUTH_TOKEN_ENDPOINT).toBe("http://localhost:3000/api/v1/oauth/token");
    expect(c.MCP_RESOURCE_METADATA_URL).toBe(
      "http://localhost:3000/.well-known/oauth-protected-resource/api/v1/mcp",
    );
  });
});
