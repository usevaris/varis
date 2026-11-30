// Routing for the public API host: api.usevaris.com/<path> must reach the
// route handlers under app/api/<path>, apart from /.well-known and Next.js's
// own assets, and must never pass through the session proxy, which would
// send it to sign-in. usevaris.com/docs must reach the docs app, and must not
// pass through the session proxy either.

import {
  getRewrittenUrl,
  isRewrite,
  // The docs call it unstable_doesProxyMatch; 16.3.4 still exports it
  // under its pre-proxy name.
  unstable_doesMiddlewareMatch,
  unstable_getResponseFromNextConfig,
} from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { VARIS_API_HOST, VARIS_DOCS_ORIGIN as DOCS_ORIGIN } from "@/lib/constants";
import nextConfig from "./next.config";
import { config as proxyConfig, proxy } from "./proxy";

const API = `https://${VARIS_API_HOST}`;

async function route(url: string) {
  const host = new URL(url).host;
  return unstable_getResponseFromNextConfig({ url, nextConfig, headers: { host } });
}

describe("the API host rewrite", () => {
  it("serves api.usevaris.com/v1/... from /api/v1/..., query included", async () => {
    const response = await route(`${API}/v1/services?q=weather&limit=5`);

    expect(isRewrite(response)).toBe(true);
    expect(getRewrittenUrl(response)).toBe(`${API}/api/v1/services?q=weather&limit=5`);
  });

  it("serves the MCP server at api.usevaris.com/v1/mcp", async () => {
    const response = await route(`${API}/v1/mcp`);

    expect(getRewrittenUrl(response)).toBe(`${API}/api/v1/mcp`);
  });

  // The URLs the two Stripe webhook endpoints are registered at.
  it("serves the Stripe webhooks at api.usevaris.com/webhooks/...", async () => {
    expect(getRewrittenUrl(await route(`${API}/webhooks/stripe`)))
      .toBe(`${API}/api/webhooks/stripe`);
    expect(getRewrittenUrl(await route(`${API}/webhooks/stripe/accounts`)))
      .toBe(`${API}/api/webhooks/stripe/accounts`);
  });

  it("serves every other folder under app/api, present or future", async () => {
    expect(getRewrittenUrl(await route(`${API}/jobs/reconcile-topups`)))
      .toBe(`${API}/api/jobs/reconcile-topups`);
    expect(getRewrittenUrl(await route(`${API}/v2/services`)))
      .toBe(`${API}/api/v2/services`);
    expect(getRewrittenUrl(await route(`${API}/v1`))).toBe(`${API}/api/v1`);
  });

  it("leaves /.well-known at the root, where OAuth discovery reads it", async () => {
    for (const path of [
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-protected-resource/v1/mcp",
      "/.well-known/oauth-protected-resource",
      "/.well-known/varis-signing-keys",
    ]) {
      expect(isRewrite(await route(`${API}${path}`)), path).toBe(false);
    }
  });

  it("only exempts the exact .well-known and _next segments", async () => {
    expect(isRewrite(await route(`${API}/_next/static/chunks/a.js`))).toBe(false);
    expect(getRewrittenUrl(await route(`${API}/.well-known-not/x`)))
      .toBe(`${API}/api/.well-known-not/x`);
    expect(getRewrittenUrl(await route(`${API}/_nextish`))).toBe(`${API}/api/_nextish`);
  });

  it("serves no dashboard page on the API host", async () => {
    expect(getRewrittenUrl(await route(`${API}/a/dashboard`))).toBe(`${API}/api/a/dashboard`);
  });

  it("leaves every path alone on any other host", async () => {
    expect(isRewrite(await route("https://usevaris.com/v1/services"))).toBe(false);
    expect(isRewrite(await route("https://usevaris.com/webhooks/stripe"))).toBe(false);
    expect(isRewrite(await route("https://usevaris.com/api/webhooks/stripe"))).toBe(false);
  });
});

// Under `next dev` the API host is api.localhost, reached at port 3000. The
// browser's Host header carries the port; Next drops it before matching, so
// the rule must name the bare hostname. Loads the config afresh, because the
// constants are read once at import.
describe("the API host under next dev", () => {
  async function devRoute(url: string) {
    vi.stubEnv("NODE_ENV", "development");
    vi.resetModules();
    try {
      const { default: devConfig } = await import("./next.config");
      return await unstable_getResponseFromNextConfig({
        url,
        nextConfig: devConfig,
        headers: { host: new URL(url).host },
      });
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  }

  it("serves api.localhost:3000/<path> from app/api/<path>", async () => {
    expect(getRewrittenUrl(await devRoute("http://api.localhost:3000/v1/services")))
      .toBe("http://api.localhost:3000/api/v1/services");
    expect(getRewrittenUrl(await devRoute("http://api.localhost:3000/webhooks/stripe")))
      .toBe("http://api.localhost:3000/api/webhooks/stripe");
  });

  it("leaves localhost:3000 alone", async () => {
    expect(isRewrite(await devRoute("http://localhost:3000/v1/services"))).toBe(false);
  });

  it("lets api.localhost:3000 requests through the proxy", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.resetModules();
    try {
      const { isApiHost } = await import("./proxy");
      const { NextRequest: DevRequest } = await import("next/server");
      const request = new DevRequest("http://api.localhost:3000/a/dashboard", {
        headers: { host: "api.localhost:3000" },
      });

      expect(isApiHost(request)).toBe(true);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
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

  it("doesn't serve the docs on the API host", async () => {
    expect(getRewrittenUrl(await route(`${API}/docs`))).toBe(`${API}/api/docs`);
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

  // The matcher can't see the host, so a path such as /webhooks/stripe on the
  // API host reaches the proxy, which must let it straight through.
  it("lets every API host request through without a session", async () => {
    for (const path of ["/webhooks/stripe", "/jobs/reconcile-topups", "/a/dashboard"]) {
      // A request to the dev server, named for the API host only by its Host
      // header, as `curl -H "Host: api.usevaris.com" localhost:3000` sends.
      const response = await proxy(
        new NextRequest(`http://localhost:3000${path}`, {
          headers: { host: VARIS_API_HOST },
        }),
      );

      expect(response.headers.get("x-middleware-next"), path).toBe("1");
      expect(response.headers.get("location"), path).toBeNull();
    }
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
