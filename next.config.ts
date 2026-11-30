import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { VARIS_API_HOST, VARIS_DOCS_ORIGIN } from "./lib/constants";

const nextConfig: NextConfig = {
  async headers() {
    return [
      // The pages that grant access: CLI sign-in and agent consent. A framed
      // copy could trick a signed-in user into clicking Approve
      // (clickjacking), so no site may frame them.
      {
        source: "/a/authorisation/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
  async rewrites() {
    return {
      // The public API lives at api.usevaris.com/v1/..., as openapi.yaml, the
      // SDK, and the CLI describe it. The route files live under
      // app/api/v1/, so on the API host each /v1 path is served from
      // /api/v1. The /api prefix never appears in a public URL.
      //
      // beforeFiles, so the rewrite applies before any page or file could
      // match /v1. Only on the API host: usevaris.com/v1 stays unrouted.
      // proxy.ts skips /v1 as well, or it would send these requests to
      // sign-in.
      //
      // /.well-known/varis-signing-keys needs no rewrite: that route
      // already lives at the root, on every host.
      beforeFiles: [
        {
          source: "/v1/:path*",
          has: [{ type: "host", value: VARIS_API_HOST }],
          destination: "/api/v1/:path*",
        },
        // The docs are their own Next.js app (usevaris/docs) with basePath
        // /docs: a multi-zone. Every /docs path, its /docs/_next assets
        // included, is proxied to that app as is. Not on the API host.
        // proxy.ts skips /docs too, or signed-out readers would be sent to
        // sign-in.
        {
          source: "/docs",
          missing: [{ type: "host", value: VARIS_API_HOST }],
          destination: `${VARIS_DOCS_ORIGIN}/docs`,
        },
        {
          source: "/docs/:path+",
          missing: [{ type: "host", value: VARIS_API_HOST }],
          destination: `${VARIS_DOCS_ORIGIN}/docs/:path+`,
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

// Sentry's build step: uploads source maps so stack traces read as source,
// and adds the tunnel route. Without SENTRY_AUTH_TOKEN, as locally, nothing
// is uploaded. Runtime options live in lib/error-reporting.ts.
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN;

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: sentryAuthToken,
  sourcemaps: { disable: !sentryAuthToken },
  widenClientFileUpload: true,
  // Browser errors go to Sentry through this app, so ad blockers that block
  // Sentry's host don't drop them. Under /api, which proxy.ts never runs on.
  tunnelRoute: "/api/monitoring",
  silent: !process.env.CI,
  telemetry: false,
});
