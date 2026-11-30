// app/api/v1/oauth/_lib/authorise.ts
//
// GET /v1/oauth/authorize, the OAuth authorisation endpoint.
//
// An MCP client such as Claude opens this in the user's browser. It can't
// see the Supabase session, which lives on usevaris.com, so it only
// validates: it checks the request, signs what it checked
// (lib/oauth/request.ts), and redirects to the consent screen at
// usevaris.com/a/authorisation/agent?request=<signed>. Nothing is stored.
//
// Order matters. Until client_id and redirect_uri are both validated, an
// error is a page here, never a redirect: redirecting to an unchecked URI
// would make this an open redirect (caveat 1). After both pass, errors go back
// to the client as error, error_description, state, and iss (RFC 6749 section
// 4.1.2.1, RFC 9207).
//
// Limited per IP ("oauthAuthorise" in lib/rate-limit.ts), before the client's
// metadata is fetched.

import { MCP_RESOURCE_URL, VARIS_APP_URL } from "@/lib/constants";
import {
  fetchClientMetadata,
  isLoopbackOnly,
  matchRedirectUri,
} from "@/lib/oauth/client";
import { logOAuthRequest } from "@/lib/oauth/log";
import { authorisationResponseUrl } from "@/lib/oauth/redirect";
import { isS256Challenge } from "@/lib/oauth/pkce";
import { signOAuthRequest } from "@/lib/oauth/request";
import { hitRateLimit, ipSubject } from "@/lib/rate-limit";

const PATH = "/v1/oauth/authorize";

/** Longer than any client's real state, short enough to keep the URL sane. */
const MAX_STATE_LENGTH = 1024;

export async function GET(request: Request) {
  const limit = await hitRateLimit("oauthAuthorise", ipSubject(request.headers));
  if (!limit.allowed) {
    const response = errorPage(
      429,
      "Too many requests",
      `Wait ${limit.retryAfterSeconds} seconds, then connect again from your client.`,
      "rate_limited",
    );
    response.headers.set("Retry-After", String(limit.retryAfterSeconds));
    return response;
  }

  const params = new URL(request.url).searchParams;
  const clientId = params.get("client_id");
  const redirectUri = params.get("redirect_uri");

  // 1. Who is asking. Never a redirect.
  if (!clientId) {
    return errorPage(400, "Missing client_id", "The client sent no client_id.", "missing_client_id");
  }
  const client = await fetchClientMetadata(clientId);
  if (!client.ok) {
    return errorPage(400, "Unknown client", client.error, "invalid_client");
  }

  // 2. Where to send the answer. Never a redirect.
  if (!redirectUri || !matchRedirectUri(redirectUri, client.metadata.redirectUris)) {
    return errorPage(
      400,
      "Invalid redirect URI",
      "The client asked to be sent somewhere it did not register.",
      "invalid_redirect_uri",
    );
  }

  // 3. Everything else goes back to the client.
  const rawState = params.get("state");
  const state = rawState && rawState.length <= MAX_STATE_LENGTH ? rawState : null;
  const back = (error: string, description: string) =>
    redirectWithError(redirectUri, error, description, state);

  if (rawState && rawState.length > MAX_STATE_LENGTH) {
    return back("invalid_request", "state is too long.");
  }
  if (params.get("response_type") !== "code") {
    return back("unsupported_response_type", "Only response_type=code is supported.");
  }
  const codeChallenge = params.get("code_challenge");
  if (!codeChallenge || !isS256Challenge(codeChallenge)) {
    return back("invalid_request", "A PKCE code_challenge is required.");
  }
  if (params.get("code_challenge_method") !== "S256") {
    return back("invalid_request", "code_challenge_method must be S256.");
  }
  const resource = params.get("resource");
  if (resource !== MCP_RESOURCE_URL) {
    return back("invalid_target", `resource must be ${MCP_RESOURCE_URL}.`);
  }
  // scope is ignored: offline_access is the only one, and a refresh token
  // comes with every approval anyway.

  const signed = signOAuthRequest({
    clientId,
    clientName: client.metadata.clientName,
    redirectUri,
    codeChallenge,
    resource,
    state,
    loopbackOnly: isLoopbackOnly(client.metadata.redirectUris),
  });

  logOAuthRequest({ path: PATH, status: 302 });
  return redirect(
    `${VARIS_APP_URL}/a/authorisation/agent?request=${encodeURIComponent(signed)}`,
  );
}

function redirect(location: string): Response {
  return new Response(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
}

function redirectWithError(
  redirectUri: string,
  error: string,
  description: string,
  state: string | null,
): Response {
  logOAuthRequest({ path: PATH, status: 302, reason: error });
  return redirect(
    authorisationResponseUrl(
      redirectUri,
      { error, errorDescription: description },
      state,
    ),
  );
}

function errorPage(
  status: number,
  title: string,
  message: string,
  reason: string,
): Response {
  logOAuthRequest({ path: PATH, status, reason });
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} · Varis</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: system-ui, sans-serif; max-width: 28rem; margin: 15vh auto; padding: 0 1rem; line-height: 1.5; }
  h1 { font-size: 1.25rem; font-weight: 500; }
  p { opacity: .7; font-size: .9rem; }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(message)}</p>
<p>Start again from your client. If this keeps happening, the client may not support Varis yet.</p>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    },
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
