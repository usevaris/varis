import { type NextRequest, NextResponse } from "next/server";
import { updateSession } from "./lib/supabase/middleware";
import {
  UTM_COOKIE,
  UTM_COOKIE_MAX_AGE,
  utmFromSearchParams,
} from "./lib/attribution";
import { VARIS_API_HOST } from "./lib/constants";

export async function proxy(request: NextRequest) {
  // The API host has no pages and no sessions: every request carries its
  // own credential, and next.config.ts rewrites it into app/api/. Sending one
  // to sign-in would break it, so it passes through untouched. Checked here
  // rather than in the matcher, because matcher values must be literals and
  // the host lives in one constant.
  if (isApiHost(request)) return NextResponse.next();

  const response = await updateSession(request);

  // First touch only: a later tagged visit never replaces the stored tags.
  // Set on redirects too, so a tagged link to a signed-in page still counts.
  const utm = utmFromSearchParams(request.nextUrl.searchParams);
  if (utm && !request.cookies.has(UTM_COOKIE)) {
    response.cookies.set(UTM_COOKIE, JSON.stringify(utm), {
      maxAge: UTM_COOKIE_MAX_AGE,
      // Not httpOnly: the sign-up form reads it in the browser.
      httpOnly: false,
      // Safari refuses Secure cookies on http://localhost.
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    });
  }

  return response;
}

/**
 * True for a request to the API host, whatever its path. Reads the Host
 * header, as the rewrite in next.config.ts does, so the two always agree:
 * under `next dev`, nextUrl carries the dev server's own host instead.
 */
export function isApiHost(request: NextRequest): boolean {
  const host = request.headers.get("host")?.split(":")[0].toLowerCase();
  return host === VARIS_API_HOST;
}

// The proxy refreshes the session on every page; only pages under /a send a
// signed-out visitor to sign-in (lib/supabase/middleware.ts). API requests carry their
// own credentials and must never be sent to sign-in: /api is the route
// files' own path, and /v1 is the public API on api.usevaris.com, before
// next.config.ts rewrites it into /api (the proxy runs before rewrites).
// Every other path on the API host reaches the proxy, which lets it through
// (isApiHost above); the /v1 exclusion just saves that call.
// /docs is the public docs app, proxied by a rewrite in next.config.ts.
// Static files skip it too, including the web manifest browsers fetch
// signed out.
export const config = {
  matcher: [
    "/((?!api|v1/|v1$|docs/|docs$|\\.well-known|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|webmanifest)$).*)",
  ],
};
