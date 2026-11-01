// Every answer the notification route gives. Each carries `continue`: false
// means the invocation is over, so the SDK stops reporting on it and doesn't
// send its result. Never an instruction to stop the provider's own work.

import type { ErrorCode, ErrorDetail } from "@/lib/api/response";
import {
  FAILURE_RESPONSES,
  type InvocationRow,
} from "@/app/api/v1/invocations/_lib/errors";

export function answer(
  status: number,
  requestId: string,
  keepReporting: boolean,
  error?: {
    code: ErrorCode;
    message: string;
    details?: ErrorDetail[];
    failure_reason?: string;
  },
): Response {
  return Response.json(
    {
      continue: keepReporting,
      ...(error ? { error } : {}),
      request_id: requestId,
    },
    { status, headers: { "X-Varis-Request-Id": requestId } },
  );
}

/**
 * The answer for a report on an invocation that already ended. A success
 * is a duplicate, and fine. A failure says why, so the provider can tell a
 * silence or a deadline from its own error.
 */
export function endedAnswer(row: InvocationRow, requestId: string): Response {
  if (row.status !== "failed" || !row.failure_reason) {
    return answer(200, requestId, false);
  }
  const failure = FAILURE_RESPONSES[row.failure_reason];
  return answer(410, requestId, false, {
    code: failure.code,
    message: "This invocation has already ended.",
    failure_reason: row.failure_reason,
  });
}

/** Varis failed to record the report. The SDK retries, so keep reporting. */
export function internalErrorAnswer(requestId: string): Response {
  return answer(500, requestId, true, {
    code: "internal_error",
    message: "Something went wrong. Retry the notification.",
  });
}
