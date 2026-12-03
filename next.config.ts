import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { VARIS_API_HOST, VARIS_DOCS_ORIGIN } from "./lib/constants";

const nextConfig: NextConfig = {
  // Files a route reads from disk, which Next can't see from imports alone:
  // skill bundles fill VARIS.md and LICENSE.txt from templates
  // (lib/fill-template.ts).
  outputFileTracingIncludes: {
    "/api/v1/skills/**": ["./lib/licenses/templates/**", "./lib/skills/delivery/templates/**"],
    "/api/v1/mcp": ["./lib/licenses/templates/**", "./lib/skills/delivery/templates/**"],
  },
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
      // The API host serves everything under app/api/: api.usevaris.com/<path>
      // is app/api/<path>. So /v1/... is the public API, /webhooks/... the
      // Stripe and GitHub webhooks, and /jobs/... the scheduled jobs, and a
      // future /v2 needs no rule of its own. The /api prefix never appears in
      // a public URL.
      //
      // beforeFiles, so the rewrite applies before any page could match.
      // Only on the API host: usevaris.com/api/... keeps answering at its
      // file path, and usevaris.com/v1 stays unrouted. proxy.ts lets every
      // API host request through untouched, or it would send these to
      // sign-in.
      //
      // Two first segments stay as they are:
      //   .well-known  OAuth metadata and the signing keys live at the app
      //                root, because they're read on every host: locally
      //                there's no API host, so OAuth discovery and
      //                `varis test` fetch them from localhost:3000.
      //   _next        Next.js's own assets, which a 404 page on this host
      //                loads.
      // The bare root, api.usevaris.com/, isn't matched either: the rule
      // needs at least one segment.
      beforeFiles: [
        {
          source: "/:first((?!(?:\\.well-known|_next)(?:/|$))[^/]+)/:rest*",
          has: [{ type: "host", value: VARIS_API_HOST }],
          destination: "/api/:first/:rest*",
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
