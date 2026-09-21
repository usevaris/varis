// Every way this route can end, in one table each.
//
// The codes below are all members of ErrorCode. The database raises its own
// vocabulary (agent_revoked, idempotency_key_reuse) and those names are useful
// in logs, but they never reach the wire: a caller branches on a closed set,
// and specificity lives in the message.

import { apiError, type ErrorCode, type ErrorDetail } from "@/lib/api/response";

export type FailureReason = "provider_error" | "timeout" | "schema_violation";

export type InvocationRow = {
  id: string;
  request_id: string;
  status: "processing" | "success" | "failed";
  failure_reason: FailureReason | null;
};

/** Agent-facing mapping for each recorded failure reason. */
export const FAILURE_RESPONSES: Record<
  FailureReason,
  { status: number; code: ErrorCode; message: string }
> = {
  provider_error: {
    status: 502,
    code: "provider_error",
    message: "The provider failed to handle the request.",
  },
  timeout: {
    status: 504,
    code: "timeout",
    message: "The provider did not respond in time.",
  },
  schema_violation: {
    status: 502,
    code: "schema_violation",
    message: "The provider returned output that does not match its schema.",
  },
};

/**
 * Exceptions raised by begin_invocation, keyed by the message it raises.
 *
 * Most of these are already caught upstream. They stay because
 * begin_invocation is the last check that runs inside a transaction, so it is
 * the one that wins a race: a service disabled between the lookup and the
 * insert lands here.
 */
export const BEGIN_ERRORS: Record<
  string,
  { status: number; code: ErrorCode; message: string }
> = {
  idempotency_key_required: {
    status: 400,
    code: "invalid_request",
    message: "The Idempotency-Key header is required.",
  },
  agent_not_found: {
    status: 401,
    code: "unauthorized",
    message: "Unrecognized credential.",
  },
  agent_revoked: {
    status: 401,
    code: "unauthorized",
    message: "This agent has been revoked.",
  },
  service_not_found: {
    status: 404,
    code: "not_found",
    message: "Service not found.",
  },
  service_not_invocable: {
    status: 409,
    code: "service_not_invocable",
    message: "This service is not published and cannot be invoked.",
  },
  idempotency_key_reuse: {
    status: 409,
    code: "conflict",
    message: "This Idempotency-Key was already used for a different service.",
  },
};

/** Spend-limit codes from check_invocation_allowed. */
export const LIMIT_MESSAGES: Record<string, string> = {
  per_call_limit_exceeded:
    "This call costs more than the agent's per-call limit allows.",
  daily_limit_exceeded: "The agent has reached its daily spend limit.",
};

export function fail(
  requestId: string,
  status: number,
  code: ErrorCode,
  message: string,
  options?: {
    details?: ErrorDetail[];
    invocationId?: string;
    replayed?: boolean;
  },
) {
  return apiError(status, code, message, requestId, options);
}

export function internalError(requestId: string, invocationId?: string) {
  return apiError(
    500,
    "internal_error",
    "Something went wrong.",
    requestId,
    invocationId ? { invocationId } : undefined,
  );
}

/**
 * The outcome recorded on the row a previous call with this Idempotency-Key
 * created. The request_id returned is the ORIGINAL one, which is how a caller
 * tells a replay from a fresh call.
 *
 * The provider payload is not stored, so a replayed success confirms the
 * outcome without repeating the output. A caller that needs the output again
 * has to keep it.
 */
export function replayResponse(row: InvocationRow) {
  if (row.status === "processing") {
    return apiError(
      409,
      "invocation_in_progress",
      "A call with this Idempotency-Key is still in progress.",
      row.request_id,
      { invocationId: row.id, replayed: true },
    );
  }

  if (row.status === "failed" && row.failure_reason) {
    const failure = FAILURE_RESPONSES[row.failure_reason];
    return apiError(
      failure.status,
      failure.code,
      failure.message,
      row.request_id,
      { invocationId: row.id, replayed: true },
    );
  }

  return Response.json(
    {
      request_id: row.request_id,
      invocation_id: row.id,
      status: "success",
      replayed: true,
    },
    { status: 200, headers: { "X-Varis-Request-Id": row.request_id } },
  );
}
