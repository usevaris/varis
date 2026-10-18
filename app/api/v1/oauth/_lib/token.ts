// app/api/v1/oauth/_lib/token.ts
//
// POST /v1/oauth/token, the OAuth token endpoint.
//
// Two grants, each one database call (Claude waits 10 seconds for a token
// and 30 for a refresh):
//
//   authorization_code  code, code_verifier, client_id, redirect_uri, and
//                       resource when sent -> exchange_oauth_code
//   refresh_token       refresh_token, client_id, and resource when sent
//                       -> rotate_oauth_refresh_token
//
// Public clients only: no client secret, PKCE instead. Form bodies only
// (RFC 6749 section 3.2). Answers in OAuth's own shape, not the Varis
// envelope, because every OAuth client switches on these exact strings:
//
//   200 { access_token, token_type, expires_in, refresh_token }
//   400 { error: "invalid_request" | "invalid_grant" | "invalid_target"
//              | "unsupported_grant_type", error_description }
//
// A dead refresh token is invalid_grant, never anything else, or Claude won't
// prompt the user to reconnect. No CORS: clients call this from a server or a
// native app, never from a browser page.

import { createHash } from "node:crypto";
import { newRequestId } from "@/lib/api/response";
import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { logOAuthRequest } from "@/lib/oauth/log";
import { isCodeVerifier, s256 } from "@/lib/oauth/pkce";

const PATH = "/v1/oauth/token";

type OAuthTokenError =
  | "invalid_request"
  | "invalid_grant"
  | "invalid_target"
  | "unsupported_grant_type"
  | "server_error";

type Issue = {
  outcome: "issued" | "invalid_grant" | "invalid_target";
  access_token: string | null;
  refresh_token: string | null;
  access_expires_at: string | null;
};

const DESCRIPTIONS: Record<Exclude<Issue["outcome"], "issued">, string> = {
  invalid_grant:
    "The code or refresh token is invalid, expired, revoked, or was issued to another client. Connect again.",
  invalid_target: "resource does not match the one this grant was issued for.",
};

/** Must match private.hash_secret: SHA-256 hex of the full token. */
function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export async function POST(request: Request) {
  const requestId = newRequestId();

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/x-www-form-urlencoded")) {
    return oauthError(
      requestId,
      "invalid_request",
      "Send the token request as application/x-www-form-urlencoded.",
    );
  }

  let form: URLSearchParams;
  try {
    form = new URLSearchParams(await request.text());
  } catch {
    return oauthError(requestId, "invalid_request", "The body could not be read.");
  }

  const grantType = form.get("grant_type") ?? undefined;

  // RFC 6749 section 3.2: no parameter more than once.
  for (const key of new Set(form.keys())) {
    if (form.getAll(key).length > 1) {
      return oauthError(requestId, "invalid_request", `${key} was sent more than once.`, grantType);
    }
  }

  const clientId = form.get("client_id");
  // Optional: a resource that is sent must match the grant's (RFC 8707).
  const resource = form.get("resource") || null;

  if (grantType === "authorization_code") {
    const code = form.get("code");
    const verifier = form.get("code_verifier");
    const redirectUri = form.get("redirect_uri");
    if (!code || !verifier || !clientId || !redirectUri) {
      return oauthError(
        requestId,
        "invalid_request",
        "code, code_verifier, client_id, and redirect_uri are required.",
        grantType,
      );
    }
    if (!isCodeVerifier(verifier)) {
      return oauthError(requestId, "invalid_grant", "The code_verifier is malformed.", grantType);
    }

    return issue(requestId, grantType, "exchange_oauth_code", {
      arg_code_hash: hashSecret(code),
      arg_client_id: clientId,
      arg_redirect_uri: redirectUri,
      arg_code_challenge: s256(verifier),
      arg_resource: resource,
    });
  }

  if (grantType === "refresh_token") {
    const refreshToken = form.get("refresh_token");
    if (!refreshToken || !clientId) {
      return oauthError(
        requestId,
        "invalid_request",
        "refresh_token and client_id are required.",
        grantType,
      );
    }

    return issue(requestId, grantType, "rotate_oauth_refresh_token", {
      arg_refresh_hash: hashSecret(refreshToken),
      arg_client_id: clientId,
      arg_resource: resource,
    });
  }

  return oauthError(
    requestId,
    grantType ? "unsupported_grant_type" : "invalid_request",
    grantType
      ? "Only authorization_code and refresh_token are supported."
      : "grant_type is required.",
    grantType,
  );
}

async function issue(
  requestId: string,
  grantType: string,
  rpc: "exchange_oauth_code" | "rotate_oauth_refresh_token",
  args: Record<string, string | null>,
): Promise<Response> {
  const { data, error } = await adminClient().rpc(rpc, args).single<Issue>();

  if (error || !data) {
    console.error("[oauth] token rpc failed", { requestId, rpc, error });
    reportError(error, { where: `oauth.${rpc}`, requestId });
    return oauthError(
      requestId,
      "server_error",
      "Could not issue a token. Try again.",
      grantType,
      500,
    );
  }

  if (data.outcome !== "issued") {
    return oauthError(requestId, data.outcome, DESCRIPTIONS[data.outcome], grantType);
  }

  const expiresIn = Math.max(
    0,
    Math.round((Date.parse(data.access_expires_at!) - Date.now()) / 1000),
  );

  logOAuthRequest({ path: PATH, grantType, status: 200 });
  return Response.json(
    {
      access_token: data.access_token,
      token_type: "Bearer",
      expires_in: expiresIn,
      refresh_token: data.refresh_token,
    },
    { headers: tokenHeaders(requestId) },
  );
}

function oauthError(
  requestId: string,
  error: OAuthTokenError,
  description: string,
  grantType?: string,
  status = 400,
): Response {
  logOAuthRequest({ path: PATH, grantType, status, reason: error });
  return Response.json(
    { error, error_description: description },
    { status, headers: tokenHeaders(requestId) },
  );
}

/** RFC 6749 section 5.1: token responses are never cached. */
function tokenHeaders(requestId: string): HeadersInit {
  return {
    "Cache-Control": "no-store",
    Pragma: "no-cache",
    "X-Varis-Request-Id": requestId,
  };
}
