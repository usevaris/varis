// POST /v1/invocations/{invocation_id}/notifications
//
// Where a provider reports on a call it accepted: started, running,
// completed, or failed. Authenticated by the call's own notification token,
// sent to the provider with the call and carried by the SDK.
//
//   authenticateNotification   the token must belong to this invocation and
//                              not have expired, or 401
//   hitRateLimit               per invocation, or 429
//   parseNotificationBody      the body must be one of the four shapes, or 400
//   recordProgress             started, running: the call goes on
//   recordCompletion           completed: checked, then settled and stored
//   recordFailure              failed: refunded
//
// Every answer carries `continue`. See ./answer.ts.

import { newRequestId } from "@/lib/api/response";
import { hashSecret } from "@/lib/crypto/secret-hash";
import { hitRateLimit } from "@/lib/rate-limit";
import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import type { InvocationRow } from "@/app/api/v1/invocations/_lib/errors";
import { answer, internalErrorAnswer } from "./answer";
import { parseNotificationBody } from "./body";
import type { NotificationContext } from "./context";
import { recordCompletion, recordFailure } from "./final-report";
import { recordProgress } from "./progress-report";

const NOTIFICATION_TOKEN_PREFIX = "var_nt_";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ invocation_id: string }> },
) {
  const requestId = newRequestId();
  const admin = adminClient();
  const { invocation_id: invocationId } = await params;

  const invocation = await authenticateNotification(
    admin,
    request.headers,
    invocationId,
    requestId,
  );
  if (invocation instanceof Response) return invocation;

  const limit = await hitRateLimit("notification", invocationId);
  if (!limit.allowed) {
    const response = answer(429, requestId, true, {
      code: "rate_limited",
      message: `Too many notifications. Retry after ${limit.retryAfterSeconds} seconds.`,
    });
    response.headers.set("Retry-After", String(limit.retryAfterSeconds));
    return response;
  }

  const parsed = parseNotificationBody(await request.json().catch(() => undefined));
  if (!parsed.ok) {
    return answer(400, requestId, true, {
      code: "invalid_request",
      message: "The notification body is invalid.",
      details: parsed.details,
    });
  }

  const context: NotificationContext = { admin, requestId, invocation };
  const { body } = parsed;
  switch (body.status) {
    case "started":
    case "running":
      return await recordProgress(context, body);
    case "completed":
      return await recordCompletion(context, body);
    case "failed":
      return await recordFailure(context, body);
  }
}

/**
 * The invocation the bearer token reports on, or the 401 (or 500) to send.
 * A wrong, expired, or other invocation's token all look the same.
 */
async function authenticateNotification(
  admin: NotificationContext["admin"],
  headers: Headers,
  invocationId: string,
  requestId: string,
): Promise<InvocationRow | Response> {
  const token = headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  const unauthorized = answer(401, requestId, false, {
    code: "unauthorized",
    message: "The notification token is missing, invalid, or expired.",
  });
  if (!token?.startsWith(NOTIFICATION_TOKEN_PREFIX)) return unauthorized;

  const { data, error } = await admin
    .rpc("authenticate_invocation_notification", {
      arg_invocation_id: invocationId,
      arg_token_hash: hashSecret(token),
    })
    .maybeSingle<InvocationRow>();

  if (error) {
    console.error("[notifications] authenticate_invocation_notification failed", {
      requestId,
      invocationId,
      error,
    });
    reportError(error, {
      where: "notifications.authenticate",
      requestId,
      invocationId,
    });
    return internalErrorAnswer(requestId);
  }
  return data ?? unauthorized;
}
