import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { DEFAULT_SIGNED_IN_PATH, safeNextPath } from "@/lib/auth/next-path";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

// Every page that needs a session lives under app/a/, so /a is the only
// protected prefix. Everything else (the website, sign-in, /sign-in/callback,
// /fund/<token>) is public. A new protected page goes under app/a/; a new
// public page needs no change here.
const PROTECTED_PREFIX = "/a";

// Decoded first, so an encoded path such as /%61/dashboard can't reach a page
// under app/a/ unchecked. A path that won't decode counts as protected.
export function isProtectedRoute(pathname: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return true;
  }
  return decoded === PROTECTED_PREFIX ||
    decoded.startsWith(`${PROTECTED_PREFIX}/`);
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
  if (!user && isProtectedRoute(pathname)) {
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
