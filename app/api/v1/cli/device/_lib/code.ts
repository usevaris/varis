// app/api/v1/cli/device/_lib/code.ts
//
// POST /v1/cli/device/code
//
// Starts the device authorisation flow behind `varis login` (RFC 8628). The
// CLI sends the machine's name and gets back a device code to poll with, a
// user code for the developer to type, and where to type it.
//
// Unauthenticated, because the developer has no token yet, so limited per IP
// ("deviceCode" in lib/rate-limit.ts). The response uses
// RFC 8628's field names so the CLI, and any OAuth tooling, reads it without a
// mapping.

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { apiError, apiSuccess, newRequestId } from "@/lib/api/response";
import { DEVICE_VERIFICATION_URL } from "@/lib/constants";
import { formatUserCode } from "@/lib/auth/user-code";
import { hitRateLimit, ipSubject, rateLimitedResponse } from "@/lib/rate-limit";

type Created = {
  device_code: string;
  user_code: string;
  expires_at: string;
  polling_interval_seconds: number;
};

export async function POST(request: Request) {
  const requestId = newRequestId();

  const limit = await hitRateLimit("deviceCode", ipSubject(request.headers));
  if (!limit.allowed) {
    return rateLimitedResponse(requestId, limit.retryAfterSeconds);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(
      400,
      "invalid_request",
      "The body is not valid JSON.",
      requestId,
    );
  }

  const deviceName = typeof body === "object" && body !== null
    ? (body as { device_name?: unknown }).device_name
    : undefined;

  if (typeof deviceName !== "string" || deviceName.trim().length === 0) {
    return apiError(
      400,
      "invalid_request",
      "device_name is required: the name of this machine, shown on the approval page.",
      requestId,
      { details: [{ path: "/device_name", message: "must be a non-empty string" }] },
    );
  }

  // No length check here. create_device_authorisation truncates a long name
  // rather than failing the sign-in, because the CLI takes it from the
  // machine's hostname and the developer has no say in it.
  const { data, error } = await adminClient()
    .rpc("create_device_authorisation", { arg_device_name: deviceName })
    .single<Created>();

  if (error || !data) {
    console.error("[cli] create_device_authorisation failed", {
      requestId,
      error,
    });
    reportError(error, { where: "cli.create_device_authorisation", requestId });
    return apiError(
      500,
      "internal_error",
      "Could not start sign-in. Try again.",
      requestId,
    );
  }

  const userCode = formatUserCode(data.user_code);
  const expiresIn = Math.max(
    0,
    Math.round((new Date(data.expires_at).getTime() - Date.now()) / 1000),
  );

  return apiSuccess(
    {
      device_code: data.device_code,
      user_code: userCode,
      verification_uri: DEVICE_VERIFICATION_URL,
      // Opens the approval page with the code filled in. The CLI prints the
      // plain URI and the code too, for a browser on another machine.
      verification_uri_complete: `${DEVICE_VERIFICATION_URL}?code=${userCode}`,
      expires_in: expiresIn,
      interval: data.polling_interval_seconds,
    },
    requestId,
  );
}
