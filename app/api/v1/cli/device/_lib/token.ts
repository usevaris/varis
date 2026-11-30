// app/api/v1/cli/device/_lib/token.ts
//
// POST /v1/cli/device/token
//
// The CLI polls this with its device code every `interval` seconds until the
// developer approves or denies at /a/authorisation/device. Unauthenticated: the
// device code is the credential.
//
// Answers in OAuth's own shape (RFC 6749 section 5, RFC 8628 section 3.5)
// rather than the Varis error envelope, because the CLI, like any OAuth
// device-flow client, switches on these exact strings:
//
//   200 { access_token, token_type, expires_in }
//   400 { error: "authorization_pending" | "slow_down" | "access_denied"
//              | "expired_token" | "invalid_grant" | "invalid_request",
//         error_description, interval? }
//   429 { error: "slow_down", ... } with Retry-After, past the per-IP
//       "deviceToken" limit in lib/rate-limit.ts. The CLI backs off and
//       keeps polling, as it does for a 400 slow_down.
//
// request_id rides along in the body and the X-Varis-Request-Id header, the
// same as every other route.

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { newRequestId } from "@/lib/api/response";
import { hitRateLimit, ipSubject } from "@/lib/rate-limit";

type Exchange = {
  outcome:
    | "approved"
    | "authorization_pending"
    | "slow_down"
    | "access_denied"
    | "expired_token"
    | "invalid_grant";
  device_token: string | null;
  token_expires_at: string | null;
  polling_interval_seconds: number | null;
};

type OAuthError = Exclude<Exchange["outcome"], "approved"> | "invalid_request";

/** Plain-language versions the CLI can print as they are. */
const DESCRIPTIONS: Record<OAuthError, string> = {
  authorization_pending:
    "Waiting for you to approve the sign-in in your browser.",
  slow_down: "Polling too often. Wait the new interval before polling again.",
  access_denied: "The sign-in was denied in the browser.",
  expired_token: "The sign-in code expired. Run varis login again.",
  invalid_grant:
    "This device code is unknown or was already used. Run varis login again.",
  invalid_request: "device_code is required.",
};

function oauthError(
  requestId: string,
  error: OAuthError,
  extra: Record<string, unknown> = {},
  status = 400,
): Response {
  return Response.json(
    {
      error,
      error_description: DESCRIPTIONS[error],
      ...extra,
      request_id: requestId,
    },
    {
      status,
      headers: {
        "X-Varis-Request-Id": requestId,
        // RFC 6749 section 5.1: token responses must not be cached.
        "Cache-Control": "no-store",
      },
    },
  );
}

export async function POST(request: Request) {
  const requestId = newRequestId();

  const limit = await hitRateLimit("deviceToken", ipSubject(request.headers));
  if (!limit.allowed) {
    const response = oauthError(requestId, "slow_down", {}, 429);
    response.headers.set("Retry-After", String(limit.retryAfterSeconds));
    return response;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return oauthError(requestId, "invalid_request");
  }

  const deviceCode = typeof body === "object" && body !== null
    ? (body as { device_code?: unknown }).device_code
    : undefined;

  if (typeof deviceCode !== "string" || deviceCode.length === 0) {
    return oauthError(requestId, "invalid_request");
  }

  const { data, error } = await adminClient()
    .rpc("exchange_device_code", { arg_device_code: deviceCode })
    .single<Exchange>();

  if (error || !data) {
    console.error("[cli] exchange_device_code failed", { requestId, error });
    reportError(error, { where: "cli.exchange_device_code", requestId });
    return Response.json(
      {
        error: "server_error",
        error_description: "Could not complete sign-in. Poll again.",
        request_id: requestId,
      },
      {
        status: 500,
        headers: {
          "X-Varis-Request-Id": requestId,
          "Cache-Control": "no-store",
        },
      },
    );
  }

  if (data.outcome !== "approved") {
    // slow_down carries the new interval so the CLI need not add 5 itself.
    const extra = data.outcome === "slow_down" ||
        data.outcome === "authorization_pending"
      ? { interval: data.polling_interval_seconds }
      : {};
    return oauthError(requestId, data.outcome, extra);
  }

  const expiresIn = Math.max(
    0,
    Math.round(
      (new Date(data.token_expires_at!).getTime() - Date.now()) / 1000,
    ),
  );

  return Response.json(
    {
      access_token: data.device_token,
      token_type: "Bearer",
      // Sliding: every request that uses the token pushes this forward.
      expires_in: expiresIn,
      request_id: requestId,
    },
    {
      headers: {
        "X-Varis-Request-Id": requestId,
        "Cache-Control": "no-store",
      },
    },
  );
}
