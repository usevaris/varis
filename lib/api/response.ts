// lib/api/response.ts
//
// One place that knows the wire format. Every public route returns through
// here, so the envelope in openapi.yaml and the envelope on the wire cannot
// drift apart.

import { randomUUID } from "node:crypto";

/** Mirrors the closed enum in openapi.yaml. Adding a member there adds one here. */
export type ErrorCode =
  | "invalid_request"
  | "input_schema_violation"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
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
  options?: { details?: ErrorDetail[]; invocationId?: string },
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
    },
    { status, headers: { "X-Varis-Request-Id": requestId } },
  );
}
