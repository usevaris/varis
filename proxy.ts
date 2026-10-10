import { type NextRequest } from "next/server";
import { updateSession } from "./lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  return await updateSession(request);
}

// The session check runs on dashboard pages only. API requests carry their
// own credentials and must never be sent to sign-in: /api is the route
// files' own path, and /v1 is the same routes on api.usevaris.com, before
// next.config.ts rewrites them to /api/v1 (the proxy runs before rewrites).
// /docs is the public docs app, proxied by a rewrite in next.config.ts.
export const config = {
  matcher: [
    "/((?!api|v1/|v1$|docs/|docs$|\\.well-known|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
