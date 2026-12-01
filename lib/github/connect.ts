import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { safeNextPath } from "@/lib/auth/next-path";
import { VARIS_APP_URL } from "@/lib/constants";
import { adminClient } from "@/lib/supabase/admin";
import { githubRequest } from "./api";
import { githubAppSetting } from "./config";

// Connecting a GitHub account to an owner: from a Connect GitHub button on
// the dashboard to a row in github_installations.
//
//   1. The button links to /a/github/connect?next=<page>. The route
//      remembers the page in a cookie (RETURN PATH below) and sends the
//      creator to githubAppInstallUrl(). They pick an account and
//      repositories on GitHub.
//   2. GitHub sends them to the app's setup URL, /a/github/setup, with an
//      installation_id. That ID can be forged, so the setup route signs it
//      with the user and owner (SIGNED STATE below) and sends them to
//      GitHub's OAuth page, which returns at once if they authorised the app
//      before.
//   3. GitHub sends them to /a/github/callback with a code.
//      connectGithubInstallation (CONNECTION CHECK below) exchanges it for
//      the user's GitHub token and checks two things with it: the GitHub
//      account is the one linked to this Varis user, and that account can
//      reach the installation. Then it records the connection, and the
//      creator lands back on the page they started from.
//
// The user token is used for those two reads and thrown away.
//
// https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/about-the-setup-url
// https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app

/** Where every Connect GitHub button links. */
export const GITHUB_CONNECT_START_PATH = "/a/github/connect";

/** Where GitHub sends the user after an install: the app's setup URL. */
export const GITHUB_APP_SETUP_PATH = "/a/github/setup";

/** Where GitHub's OAuth page sends the user: the app's callback URL. */
export const GITHUB_APP_CALLBACK_PATH = "/a/github/callback";

/** Where /a/github/connect sends a creator to install the app. */
export function githubAppInstallUrl(): string {
  return `https://github.com/apps/${encodeURIComponent(githubAppSetting("slug"))}/installations/new`;
}

/** GitHub's OAuth page for the app, carrying the signed state. */
export function githubAuthorizeUrl(state: string): string {
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", githubAppSetting("clientId"));
  url.searchParams.set("redirect_uri", `${VARIS_APP_URL}${GITHUB_APP_CALLBACK_PATH}`);
  url.searchParams.set("state", state);
  return url.toString();
}

// RETURN PATH ------------------------------------------------------------------
//
// Where a creator lands afterwards: the dashboard page they started from,
// such as /a/skills, /a/services, or /a/settings, so connecting doesn't break
// their flow. The page can't ride along through GitHub, because the install
// page doesn't document passing anything back to the setup URL. So the
// connect route keeps it in a short-lived cookie, and the setup and callback
// routes read it when they send the creator back with ?github=<outcome>.
//
// The cookie only ever names a path under /a, checked when it's written and
// again when it's read, so it can't become an open redirect.

/** Holds the page to return to while the creator is on GitHub. */
export const GITHUB_RETURN_COOKIE = "varis_github_return";

/** Long enough to pick repositories on GitHub. */
const GITHUB_RETURN_COOKIE_MAX_AGE = 30 * 60;

/** The routes that read the cookie. */
const GITHUB_RETURN_COOKIE_PATH = "/a/github";

/** Where a creator lands when the page they started from is unknown. */
export const DEFAULT_GITHUB_RETURN_PATH = "/a/skills";

/** The href for a Connect GitHub button on `fromPath`. */
export function githubConnectHref(fromPath: string): string {
  return `${GITHUB_CONNECT_START_PATH}?next=${encodeURIComponent(fromPath)}`;
}

/** A dashboard path to return to, or the default for anything else. */
export function githubReturnPath(value: string | null | undefined): string {
  const path = safeNextPath(value);
  return path?.startsWith("/a/") ? path : DEFAULT_GITHUB_RETURN_PATH;
}

/** Remembers `path` for the trip through GitHub. */
export function rememberGithubReturnPath(response: NextResponse, path: string): void {
  response.cookies.set(GITHUB_RETURN_COOKIE, githubReturnPath(path), {
    maxAge: GITHUB_RETURN_COOKIE_MAX_AGE,
    httpOnly: true,
    // Safari refuses Secure cookies on http://localhost.
    secure: process.env.NODE_ENV === "production",
    // Lax: the cookie must come back on GitHub's top-level redirect.
    sameSite: "lax",
    path: GITHUB_RETURN_COOKIE_PATH,
  });
}

/**
 * Sends the creator back where they started, with ?github=<outcome> for the
 * page to show. Ends the trip, so the cookie is cleared.
 */
export function returnFromGithub(request: NextRequest, outcome: string): NextResponse {
  const path = githubReturnPath(request.cookies.get(GITHUB_RETURN_COOKIE)?.value);
  const url = new URL(path, request.url);
  url.searchParams.set("github", outcome);
  const response = NextResponse.redirect(url);
  response.cookies.delete({ name: GITHUB_RETURN_COOKIE, path: GITHUB_RETURN_COOKIE_PATH });
  return response;
}

// SIGNED STATE -----------------------------------------------------------------
//
// The state that carries an install through GitHub's OAuth page and back to
// the callback: which Varis user, owner, and installation the callback is
// checking. Signed, so none can be swapped on the way; bound to the user, so
// a link someone else started is refused; short-lived, so it goes stale.
//
// The same pattern as OAuth requests (lib/oauth/request.ts) and funding links
// (lib/payments/funding-link.ts). The key is derived from the app's client
// secret rather than kept as a secret of its own: a forged state gains
// nothing past the callback's own checks, and deriving keeps this signature
// apart from anything else the client secret does.
//
// Token: base64url(JSON payload) "." base64url(HMAC-SHA256 of that string).

/** Long enough to approve on GitHub, short enough to go stale. */
export const CONNECT_STATE_TTL_SECONDS = 10 * 60;

/** Names what the derived key signs. Change it and every state in flight goes invalid. */
const CONNECT_STATE_KEY_LABEL = "varis/github/connect-state/v1";

export type ConnectState = {
  userId: string;
  ownerId: string;
  installationId: number;
};

type StatePayload = {
  /** Format version, so the shape can change without misreading old states. */
  v: 1;
  /** Expiry, in seconds since the epoch. */
  e: number;
  u: string;
  o: string;
  i: number;
};

export type ReadConnectStateResult =
  | { status: "valid"; state: ConnectState }
  | { status: "expired" }
  | { status: "invalid" };

/** The signed `state` for GitHub's OAuth page. */
export function signConnectState(state: ConnectState, now: Date = new Date()): string {
  const payload: StatePayload = {
    v: 1,
    e: Math.floor(now.getTime() / 1000) + CONNECT_STATE_TTL_SECONDS,
    u: state.userId,
    o: state.ownerId,
    i: state.installationId,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${signState(body)}`;
}

/** Checks a state's signature, shape, and expiry. Never throws on bad input. */
export function readConnectState(token: string, now: Date = new Date()): ReadConnectStateResult {
  const [body, signature, ...rest] = token.split(".");
  if (!body || !signature || rest.length > 0) return { status: "invalid" };

  const expected = Buffer.from(signState(body), "base64url");
  const given = Buffer.from(signature, "base64url");
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { status: "invalid" };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { status: "invalid" };
  }
  if (!isStatePayload(payload)) return { status: "invalid" };
  if (payload.e * 1000 <= now.getTime()) return { status: "expired" };

  return {
    status: "valid",
    state: { userId: payload.u, ownerId: payload.o, installationId: payload.i },
  };
}

function signState(body: string): string {
  const key = createHmac("sha256", githubAppSetting("clientSecret"))
    .update(CONNECT_STATE_KEY_LABEL)
    .digest();
  return createHmac("sha256", key).update(body).digest("base64url");
}

function isStatePayload(value: unknown): value is StatePayload {
  if (typeof value !== "object" || value === null) return false;
  const p = value as Record<string, unknown>;
  return p.v === 1 &&
    Number.isSafeInteger(p.e) &&
    typeof p.u === "string" &&
    typeof p.o === "string" &&
    Number.isSafeInteger(p.i) &&
    (p.i as number) > 0;
}

// CONNECTION CHECK -------------------------------------------------------------

/** How a connection attempt ended, as ?github= on the return page. */
export type ConnectOutcome =
  | "connected"
  | "already_connected"
  /** The state was forged, belongs to someone else, or went stale. */
  | "invalid"
  /** The GitHub account that approved isn't the one linked to this user. */
  | "not_linked"
  /** That GitHub account can't reach the installation. */
  | "not_found"
  /** Another workspace connected the installation first. */
  | "taken"
  /** GitHub or the database failed. Worth trying again. */
  | "failed";

/**
 * Checks and records a connection, for the callback route. `actor` comes
 * from the session, never the request.
 */
export async function connectGithubInstallation(args: {
  actor: { userId: string; ownerId: string };
  code: string;
  state: string;
}): Promise<ConnectOutcome> {
  const read = readConnectState(args.state);
  if (read.status !== "valid" || !isSameActor(read.state, args.actor)) return "invalid";
  const { installationId } = read.state;

  let userToken: string;
  try {
    userToken = await exchangeCode(args.code);
  } catch (err) {
    console.error("[github-connect] code exchange failed", { message: errorMessage(err) });
    return "invalid";
  }

  try {
    const githubUser = await githubRequest<{ id: number }>("/user", { token: userToken });
    const linked = await linkedUserId(githubUser.id);
    if (linked !== args.actor.userId) return "not_linked";

    const installation = await findUserInstallation(userToken, installationId);
    if (!installation) return "not_found";

    const { data, error } = await adminClient().rpc("connect_github_installation", {
      arg_installation_id: installationId,
      arg_owner_id: args.actor.ownerId,
      arg_user_id: args.actor.userId,
      arg_account_id: installation.account.id,
      arg_account_login: installation.account.login,
      arg_account_type: installation.account.type,
    });
    if (error) {
      if (error.code === "23505") return "taken";
      throw new Error(`connect_github_installation failed: ${error.code}`);
    }
    return data as "connected" | "already_connected";
  } catch (err) {
    console.error("[github-connect] failed", { message: errorMessage(err) });
    return "failed";
  }
}

function isSameActor(state: ConnectState, actor: { userId: string; ownerId: string }): boolean {
  return state.userId === actor.userId && state.ownerId === actor.ownerId;
}

/** Exchanges the OAuth code for the user's GitHub token. */
async function exchangeCode(code: string): Promise<string> {
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: githubAppSetting("clientId"),
      client_secret: githubAppSetting("clientSecret"),
      code,
      redirect_uri: `${VARIS_APP_URL}${GITHUB_APP_CALLBACK_PATH}`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  // GitHub answers 200 with { error } for a bad or spent code.
  const body = (await response.json().catch(() => null)) as
    | { access_token?: string; error?: string }
    | null;
  if (!response.ok || !body?.access_token) {
    throw new Error(`token exchange refused: ${body?.error ?? response.status}`);
  }
  return body.access_token;
}

/** The Varis user who linked this GitHub account, or null. */
async function linkedUserId(githubUserId: number): Promise<string | null> {
  const { data, error } = await adminClient().rpc("user_id_for_github_account", {
    arg_github_user_id: String(githubUserId),
  });
  if (error) throw new Error(`user_id_for_github_account failed: ${error.code}`);
  return (data as string | null) ?? null;
}

type UserInstallation = {
  id: number;
  account: { id: number; login: string; type: "User" | "Organization" };
};

/** Pages of 100 searched before giving up: 1,000 installations. */
const MAX_INSTALLATION_PAGES = 10;

/**
 * The installation, when the user's token can reach it: GitHub lists only
 * installations the user has explicit access to. Null otherwise.
 */
async function findUserInstallation(
  userToken: string,
  installationId: number,
): Promise<UserInstallation | null> {
  for (let page = 1; page <= MAX_INSTALLATION_PAGES; page++) {
    const list = await githubRequest<{ installations: UserInstallation[] }>(
      `/user/installations?per_page=100&page=${page}`,
      { token: userToken },
    );
    const match = list.installations.find((i) => i.id === installationId);
    if (match) return match;
    if (list.installations.length < 100) return null;
  }
  return null;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
