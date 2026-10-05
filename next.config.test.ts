// Routing for the public API host: api.usevaris.com/v1/... must reach the
// route handlers under app/api/v1, and must never pass through the session
// proxy, which would send it to sign-in.

import {
  getRewrittenUrl,
  isRewrite,
  // The docs call it unstable_doesProxyMatch; 16.3.4 still exports it
  // under its pre-proxy name.
  unstable_doesMiddlewareMatch,
  unstable_getResponseFromNextConfig,
} from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";
import { VARIS_API_HOST } from "@/lib/constants";
import nextConfig from "./next.config";
import { config as proxyConfig } from "./proxy";

async function route(url: string) {
  const host = new URL(url).host;
  return unstable_getResponseFromNextConfig({ url, nextConfig, headers: { host } });
}

describe("the API host rewrite", () => {
  it("serves api.usevaris.com/v1/... from /api/v1/..., query included", async () => {
    const response = await route(`https://${VARIS_API_HOST}/v1/services?q=weather&limit=5`);

    expect(isRewrite(response)).toBe(true);
    expect(getRewrittenUrl(response)).toBe(`https://${VARIS_API_HOST}/api/v1/services?q=weather&limit=5`);
  });

  it("serves the MCP server at api.usevaris.com/v1/mcp", async () => {
    const response = await route(`https://${VARIS_API_HOST}/v1/mcp`);

    expect(getRewrittenUrl(response)).toBe(`https://${VARIS_API_HOST}/api/v1/mcp`);
  });

  it("leaves /v1 alone on any other host", async () => {
    const response = await route("https://usevaris.com/v1/services");

    expect(isRewrite(response)).toBe(false);
  });
});

describe("the session proxy", () => {
  const runsOn = (url: string) =>
    unstable_doesMiddlewareMatch({ config: proxyConfig, nextConfig, url });

  it("never runs on API paths", () => {
    expect(runsOn("/v1/services")).toBe(false);
    expect(runsOn("/v1")).toBe(false);
    expect(runsOn("/api/v1/services")).toBe(false);
    expect(runsOn("/v1/mcp")).toBe(false);
    expect(runsOn("/api/v1/mcp")).toBe(false);
    expect(runsOn("/api/webhooks/stripe")).toBe(false);
    expect(runsOn("/.well-known/varis-signing-keys")).toBe(false);
  });

  it("still runs on dashboard pages, including ones that start with v1", () => {
    expect(runsOn("/dashboard")).toBe(true);
    expect(runsOn("/authorisation/device")).toBe(true);
    expect(runsOn("/v1-notes")).toBe(true);
  });
});
