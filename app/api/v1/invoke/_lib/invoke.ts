// app/api/v1/invoke/_lib/invoke.ts
//
// POST /v1/invoke: the execution gateway over HTTP. This file only reads the
// request and writes the response. Everything between, from input validation
// to the ledger, lives in invokeService, which the MCP server shares.

import { requireAgent } from "@/lib/supabase/gateway-actor";
import { newRequestId } from "@/lib/api/response";
import { hitRateLimit, rateLimitedResponse } from "@/lib/rate-limit";
import { fail, invokeResultToResponse } from "./errors";
import { invokeService } from "./invoke-service";

export async function POST(request: Request) {
  const requestId = newRequestId();

  // 1. Parse ---------------------------------------------------------------

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return invokeResultToResponse(
      fail(
        requestId,
        400,
        "invalid_request",
        "The request body must be valid JSON.",
      ),
    );
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return invokeResultToResponse(
      fail(
        requestId,
        400,
        "invalid_request",
        "The request body must be a JSON object.",
      ),
    );
  }

  const { service_id: serviceId } = body as { service_id?: unknown };
  if (typeof serviceId !== "string" || serviceId.length === 0) {
    return invokeResultToResponse(
      fail(requestId, 400, "invalid_request", "service_id is required."),
    );
  }

  // A service that takes no input needs none: a missing input is {}. It
  // still goes through schema validation, so a service with required fields
  // rejects it with the fields named.
  const input = "input" in body ? (body as { input: unknown }).input : {};

  const idempotencyKey = request.headers.get("idempotency-key")?.trim();
  if (!idempotencyKey) {
    return invokeResultToResponse(
      fail(
        requestId,
        400,
        "invalid_request",
        "The Idempotency-Key header is required.",
      ),
    );
  }

  // 2. Authenticate ---------------------------------------------------------

  const auth = await requireAgent(request.headers);
  if (!auth.ok) {
    const code = auth.status === 403
      ? "forbidden"
      : auth.status === 500
      ? "internal_error"
      : "unauthorized";
    return invokeResultToResponse(
      fail(requestId, auth.status, code, auth.message),
    );
  }

  // 3. Rate limit, per agent -----------------------------------------------

  const limit = await hitRateLimit("invoke", auth.actor.agentId);
  if (!limit.allowed) {
    return rateLimitedResponse(requestId, limit.retryAfterSeconds);
  }

  // 4. Run the call ---------------------------------------------------------

  const result = await invokeService({
    actor: auth.actor,
    serviceId,
    input,
    idempotencyKey,
    requestId,
  });

  return invokeResultToResponse(result);
}
