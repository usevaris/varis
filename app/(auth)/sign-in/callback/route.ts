import { type NextRequest, NextResponse } from "next/server";
import { DEFAULT_SIGNED_IN_PATH, safeNextPath } from "@/lib/auth/next-path";
import { UTM_COOKIE, utmFromCookie } from "@/lib/attribution";
import { addNewSignupToResend } from "@/lib/auth/new-signup";
import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { serverClient } from "@/lib/supabase/server";

// Where GitHub sign-in lands. Supabase sends the browser here with a one-time
// ?code= after GitHub approves; exchanging it with the PKCE verifier that
// signInWithOAuth left in a cookie sets the session cookies. The exchange has
// to run on the server so the session reaches server components and the
// proxy, and so the sign-up attribution below can use the service role.
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"));
  const code = searchParams.get("code");

  // Linking GitHub to a signed-in account (githubLinkCallbackUrl) fails back
  // to the page that started it, such as when the GitHub account already
  // belongs to another Varis user.
  const fail = searchParams.get("link") === "github" && next
    ? () => linkFailed(request, next)
    : () => signInFailed(request, next);

  // GitHub denied, Supabase refused, or the code is missing or spent.
  // Supabase reports the first two as ?error= with no code.
  if (!code) return fail();

  const supabase = await serverClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    console.error("[auth] code exchange failed", { error });
    return fail();
  }

  // signInWithOAuth takes no user metadata, so a GitHub signup gets its
  // first-touch tags here. The function ignores users who already existed.
  // Best effort: a failure costs one row its attribution, never the sign-in.
  const utm = utmFromCookie(request.cookies.get(UTM_COOKIE)?.value);
  if (Object.keys(utm).length > 0) {
    const { error: utmError } = await adminClient().rpc("record_signup_utm", {
      arg_user_id: data.user.id,
      arg_utm_source: utm.utm_source ?? null,
      arg_utm_medium: utm.utm_medium ?? null,
      arg_utm_campaign: utm.utm_campaign ?? null,
    });
    if (utmError) {
      console.error("[auth] record_signup_utm failed", { error: utmError });
      reportError(utmError, {
        where: "auth.record_signup_utm",
        userId: data.user.id,
      });
    }
  }

  // Ignores users who already existed, and never throws.
  await addNewSignupToResend(data.user);

  return NextResponse.redirect(
    new URL(next ?? DEFAULT_SIGNED_IN_PATH, request.url),
  );
}

/** Back to sign-in with the GitHub error shown, keeping where they were going. */
function linkFailed(request: NextRequest, next: string) {
  const page = new URL(next, request.url);
  page.searchParams.set("github_link", "failed");
  return NextResponse.redirect(page);
}

function signInFailed(request: NextRequest, next: string | null) {
  const signIn = new URL("/sign-in", request.url);
  signIn.searchParams.set("error", "github");
  if (next) signIn.searchParams.set("next", next);
  return NextResponse.redirect(signIn);
}
