// One place that knows the wire format. Every public route returns through
// here, so the envelope in openapi.yaml and the envelope on the wire cannot
// drift apart.

import { randomUUID } from "node:crypto";

/**
 * Mirrors the closed enum in openapi.yaml. Adding a member there adds one
 * here.
 *
 * A route NEVER invents a code outside this list. The SDK generates a union
 * type from it, so an unlisted code is an unhandled case in every installed
 * client. Specificity belongs in `message`, which callers do not parse.
 */
export type ErrorCode =
  | "invalid_request"
  | "input_schema_violation"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "output_burnt"
  | "service_not_invocable"
  | "insufficient_funds"
  | "rate_limited"
  | "provider_error"
  | "schema_violation"
  | "timeout"
  | "internal_error";

export type ErrorDetail = { path: string; message: string };

export function newRequestId(): string {
  return `var_req_${randomUUID()}`;
}

/**
 * Every response carries the request id in both the header and the body. The
 * header survives a client that discards the body on a non-2xx; the body
 * survives a client that only logs JSON.
 */
export function apiSuccess(
  body: Record<string, unknown>,
  requestId: string,
  status = 200,
): Response {
  return Response.json(
    { ...body, request_id: requestId },
    { status, headers: { "X-Varis-Request-Id": requestId } },
  );
}

export function apiError(
  status: number,
  code: ErrorCode,
  message: string,
  requestId: string,
  options?: {
    details?: ErrorDetail[];
    invocationId?: string;
    replayed?: boolean;
    completedAt?: string;
  },
): Response {
  return Response.json(
    {
      error: {
        code,
        message,
        ...(options?.details?.length ? { details: options.details } : {}),
      },
      request_id: requestId,
      ...(options?.invocationId ? { invocation_id: options.invocationId } : {}),
      ...(options?.replayed ? { replayed: true } : {}),
      ...(options?.completedAt ? { completed_at: options.completedAt } : {}),
    },
    { status, headers: { "X-Varis-Request-Id": requestId } },
  );
}

/** The 402's message, shared by every surface that reports insufficient funds. */
export const INSUFFICIENT_FUNDS_MESSAGE = "The balance does not cover this call.";

/**
 * The 402. Its own function because the extra fields nest INSIDE `error`,
 * which apiError cannot express, and because this is the one error an agent is
 * expected to recover from without a human: it says how short it is and where
 * to top up.
 */
export type InsufficientFundsBody = {
  message: string;
  shortfall_credits: number;
  funding_url: string;
  /** Set when this call earned the owner's first-action grant. */
  granted_credits?: number;
};

export function apiInsufficientFunds(
  requestId: string,
  body: InsufficientFundsBody,
): Response {
  return Response.json(
    {
      error: { code: "insufficient_funds" as const, ...body },
      request_id: requestId,
    },
    { status: 402, headers: { "X-Varis-Request-Id": requestId } },
  );
}

/**
 * A credential check's failure in the Varis envelope. The resolver's codes
 * are narrower than the wire enum, so they collapse to its three.
 */
export function apiAuthError(
  failure: { status: number; message: string },
  requestId: string,
): Response {
  const code: ErrorCode = failure.status === 403
    ? "forbidden"
    : failure.status === 500
    ? "internal_error"
    : "unauthorized";
  return apiError(failure.status, code, failure.message, requestId);
}
