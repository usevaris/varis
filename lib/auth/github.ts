// GitHub sign-in, for both the sign-in and sign-up pages. One flow covers
// both: Supabase creates the account on a first GitHub sign-in, and
// handle_new_user provisions it like any other signup.

import { safeNextPath } from "@/lib/auth/next-path";

export const GITHUB_CALLBACK_PATH = "/sign-in/callback";

/**
 * Where Supabase sends the browser after GitHub, carrying ?next= so a
 * developer who started from the CLI's approval link lands back on it. The
 * origin must match an entry in the auth redirect allow-list, or Supabase
 * silently falls back to site_url.
 */
export function githubCallbackUrl(
  origin: string,
  next: string | null | undefined,
): string {
  const url = new URL(GITHUB_CALLBACK_PATH, origin);
  const safeNext = safeNextPath(next);
  if (safeNext) url.searchParams.set("next", safeNext);
  return url.toString();
}

/**
 * The same callback, for linking GitHub to a signed-in account
 * (supabase.auth.linkIdentity) from /a/skills. `link=github` tells the
 * callback that a failure belongs back on `next`, with ?github_link=failed,
 * not on the sign-in page: the user is already signed in.
 */
export function githubLinkCallbackUrl(origin: string, next: string): string {
  const url = new URL(githubCallbackUrl(origin, next));
  url.searchParams.set("link", "github");
  return url.toString();
}
