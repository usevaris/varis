import { type NextRequest } from "next/server";
import { updateSession } from "./lib/supabase/middleware";
import {
  UTM_COOKIE,
  UTM_COOKIE_MAX_AGE,
  utmFromSearchParams,
} from "./lib/attribution";

export async function proxy(request: NextRequest) {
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

// The proxy refreshes the session on every page; only pages under /a send a
// signed-out visitor to sign-in (lib/supabase/middleware.ts). API requests carry their
// own credentials and must never be sent to sign-in: /api is the route
// files' own path, and /v1 is the same routes on api.usevaris.com, before
// next.config.ts rewrites them to /api/v1 (the proxy runs before rewrites).
// /docs is the public docs app, proxied by a rewrite in next.config.ts.
// Static files skip it too, including the web manifest browsers fetch
// signed out.
export const config = {
  matcher: [
    "/((?!api|v1/|v1$|docs/|docs$|\\.well-known|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|webmanifest)$).*)",
  ],
};
