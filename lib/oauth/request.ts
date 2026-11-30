import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// The OAuth authorisation request, on its way from the authorisation endpoint
// to the consent screen.
//
// The two live on different hosts. /v1/oauth/authorize answers on
// api.usevaris.com, which can't see the Supabase session; the consent screen
// lives on usevaris.com, where the session cookies are. So the endpoint
// validates the request, signs what it validated, and redirects to
// /a/authorisation/agent?request=<signed>. Nothing is stored until the user
// clicks Approve.
//
// The HMAC makes the fields tamper-proof: a user can't swap the redirect URI
// or the code challenge on the way, because the signature would no longer
// check. The same pattern as funding links (lib/payments/funding-link.ts).
//
// Token: base64url(JSON payload) "." base64url(HMAC-SHA256 of that string).

/** Long enough to sign in and decide, short enough to go stale. */
export const OAUTH_REQUEST_TTL_SECONDS = 10 * 60;

/** What the authorisation endpoint validated, and the consent screen shows. */
export type OAuthRequest = {
  /** The CIMD URL. Its host is the client's identity, not its name. */
  clientId: string;
  /** client_name from the CIMD document. Self-written: show the host too. */
  clientName: string;
  /** Matched against the CIMD document's redirect_uris. */
  redirectUri: string;
  /** PKCE S256 challenge. */
  codeChallenge: string;
  /** Always MCP_RESOURCE_URL today. */
  resource: string;
  /** The client's own value, echoed back. Null when it sent none. */
  state: string | null;
  /**
   * Every redirect URI the client registered is a loopback address, so any
   * local program could claim to be it. The consent screen warns.
   */
  loopbackOnly: boolean;
};

type Payload = {
  /** Format version, so the shape can change without misreading old requests. */
  v: 1;
  /** Expiry, in seconds since the epoch. */
  e: number;
} & OAuthRequest;

export type ReadOAuthRequestResult =
  | { status: "valid"; request: OAuthRequest }
  | { status: "expired" }
  | { status: "invalid" };

/** The signed `request` parameter for the consent screen. */
export function signOAuthRequest(
  request: OAuthRequest,
  now: Date = new Date(),
): string {
  const payload: Payload = {
    v: 1,
    e: Math.floor(now.getTime() / 1000) + OAUTH_REQUEST_TTL_SECONDS,
    ...request,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

/** Checks a signed request's signature, shape, and expiry. Never throws on bad input. */
export function readOAuthRequest(
  token: string,
  now: Date = new Date(),
): ReadOAuthRequestResult {
  const [body, signature, ...rest] = token.split(".");
  if (!body || !signature || rest.length > 0) return { status: "invalid" };

  const expected = Buffer.from(sign(body), "base64url");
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
  if (!isPayload(payload)) return { status: "invalid" };

  if (payload.e * 1000 <= now.getTime()) return { status: "expired" };

  return {
    status: "valid",
    request: {
      clientId: payload.clientId,
      clientName: payload.clientName,
      redirectUri: payload.redirectUri,
      codeChallenge: payload.codeChallenge,
      resource: payload.resource,
      state: payload.state,
      loopbackOnly: payload.loopbackOnly,
    },
  };
}

function sign(body: string): string {
  const secret = process.env.OAUTH_REQUEST_SECRET;
  if (!secret) throw new Error("OAUTH_REQUEST_SECRET is not set");
  return createHmac("sha256", secret).update(body).digest("base64url");
}

function isPayload(value: unknown): value is Payload {
  if (typeof value !== "object" || value === null) return false;
  const p = value as Record<string, unknown>;
  return p.v === 1 &&
    Number.isSafeInteger(p.e) &&
    typeof p.clientId === "string" &&
    typeof p.clientName === "string" &&
    typeof p.redirectUri === "string" &&
    typeof p.codeChallenge === "string" &&
    typeof p.resource === "string" &&
    (p.state === null || typeof p.state === "string") &&
    typeof p.loopbackOnly === "boolean";
}
