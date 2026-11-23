import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { DEFAULT_SIGNED_IN_PATH, safeNextPath } from "@/lib/auth/next-path";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

// Routes reachable without a session. Everything else (including any new
// route added under app/(protected)) requires one.
// /auth/callback is where GitHub sign-in lands, before any session exists.
// /, /agent-services, and /research are the website's pages.
const PUBLIC_ROUTES = [
  "/",
  "/agent-services",
  "/research",
  "/sign-in",
  "/sign-up",
  "/auth/callback",
];

// Route prefixes reachable without a session. /fund/<token> is the funding
// link an agent hands its human, who is usually signed out; the token is the
// page's own authority. /legal/ holds the terms and privacy policy, which
// anyone must be able to read before signing up. /research/ holds each
// research paper. /opengraph-image is the
// website's link preview, fetched by crawlers that never sign in; Next adds
// a hash to its path.
const PUBLIC_PREFIXES = ["/fund/", "/legal/", "/research/", "/opengraph-image"];

function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.includes(pathname) ||
    PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

// Auth routes an already-signed-in user shouldn't see.
const AUTH_ROUTES = ["/sign-in", "/sign-up"];

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    SUPABASE_URL,
    PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    },
  );

  // Do not remove this call. It refreshes the session token.
  const { data: { user } } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;

  // Remember where they were going, query included, so the CLI's approval
  // link survives the trip through sign-in with its ?code= intact, and the
  // agent consent screen with its signed ?request=.
  if (!user && !isPublicRoute(pathname)) {
    const signIn = new URL("/sign-in", request.url);
    signIn.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(signIn);
  }

  if (user && AUTH_ROUTES.includes(pathname)) {
    const next = safeNextPath(request.nextUrl.searchParams.get("next"));
    return NextResponse.redirect(
      new URL(next ?? DEFAULT_SIGNED_IN_PATH, request.url),
    );
  }

  return supabaseResponse;
}
