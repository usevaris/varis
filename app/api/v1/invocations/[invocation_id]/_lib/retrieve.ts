// GET /v1/invocations/{invocation_id}
//
// The outcome of one of the owner's invocations, answered exactly as a
// same-key retry of POST /v1/invocations would be. Lets an agent check on a call
// without its service_id, input, and idempotency key.

import { newRequestId } from "@/lib/api/response";
import { hitRateLimit, rateLimitedResponse } from "@/lib/rate-limit";
import { requireAgent } from "@/lib/supabase/gateway-actor";
import {
  agentAuthFailure,
  invokeResultToResponse,
} from "@/app/api/v1/invocations/_lib/errors";
import { lookupInvocation } from "@/app/api/v1/invocations/_lib/lookup";

export async function GET(
  request: Request,
  context: { params: Promise<{ invocation_id: string }> },
) {
  const requestId = newRequestId();

  const auth = await requireAgent(request.headers);
  if (!auth.ok) {
    return invokeResultToResponse(agentAuthFailure(requestId, auth));
  }

  // Shares the agent's invoke limit: a lookup stands in for a retry.
  const limit = await hitRateLimit("invoke", auth.actor.agentId);
  if (!limit.allowed) {
    return rateLimitedResponse(requestId, limit.retryAfterSeconds);
  }

  // params is a promise in Next 15 and later.
  const { invocation_id: invocationId } = await context.params;

  const result = await lookupInvocation({
    actor: auth.actor,
    invocationId,
    requestId,
  });
  return invokeResultToResponse(result);
}
