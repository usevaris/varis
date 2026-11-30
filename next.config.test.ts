// Routing for the public API host: api.usevaris.com/v1/... must reach the
// route handlers under app/api/v1, and must never pass through the session
// proxy, which would send it to sign-in. usevaris.com/docs must reach the
// docs app, and must not pass through the session proxy either.

import {
  getRewrittenUrl,
  isRewrite,
  // The docs call it unstable_doesProxyMatch; 16.3.4 still exports it
  // under its pre-proxy name.
  unstable_doesMiddlewareMatch,
  unstable_getResponseFromNextConfig,
} from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";
import { VARIS_API_HOST, VARIS_DOCS_ORIGIN as DOCS_ORIGIN } from "@/lib/constants";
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

describe("the docs rewrite", () => {
  it("forwards to a bare origin, or /docs redirects in a loop", () => {
    expect(new URL(DOCS_ORIGIN).origin).toBe(DOCS_ORIGIN);
  });

  it("serves usevaris.com/docs from the docs app", async () => {
    const response = await route("https://usevaris.com/docs");

    expect(getRewrittenUrl(response)).toBe(`${DOCS_ORIGIN}/docs`);
  });

  it("serves docs pages, assets, and search, query included", async () => {
    expect(getRewrittenUrl(await route("https://usevaris.com/docs/reference/invoke")))
      .toBe(`${DOCS_ORIGIN}/docs/reference/invoke`);
    expect(getRewrittenUrl(await route("https://usevaris.com/docs/_next/static/chunks/a.js")))
      .toBe(`${DOCS_ORIGIN}/docs/_next/static/chunks/a.js`);
    expect(getRewrittenUrl(await route("https://usevaris.com/docs/api/search?query=invoke")))
      .toBe(`${DOCS_ORIGIN}/docs/api/search?query=invoke`);
  });

  it("leaves paths that only start with docs alone", async () => {
    expect(isRewrite(await route("https://usevaris.com/docsearch"))).toBe(false);
  });

  it("leaves /docs alone on the API host", async () => {
    expect(isRewrite(await route(`https://${VARIS_API_HOST}/docs`))).toBe(false);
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

  it("never runs on the docs", () => {
    expect(runsOn("/docs")).toBe(false);
    expect(runsOn("/docs/reference/invoke")).toBe(false);
  });

  it("still runs on dashboard pages, including ones that start with v1", () => {
    expect(runsOn("/a/dashboard")).toBe(true);
    expect(runsOn("/a/authorisation/device")).toBe(true);
    expect(runsOn("/v1-notes")).toBe(true);
    expect(runsOn("/docsearch")).toBe(true);
  });
});

describe("the authorisation pages", () => {
  it.each(["/a/authorisation/agent", "/a/authorisation/device"])(
    "can't be framed: %s",
    async (path) => {
      const response = await route(`https://usevaris.com${path}?request=x`);

      expect(response.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
      expect(response.headers.get("x-frame-options")).toBe("DENY");
    },
  );
});
