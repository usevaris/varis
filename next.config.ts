import type { NextConfig } from "next";
import { VARIS_API_HOST } from "./lib/constants";

const nextConfig: NextConfig = {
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
      ],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
