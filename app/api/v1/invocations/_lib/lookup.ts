// Looking up an invocation by its id: GET /v1/invocations/{invocation_id} and
// the MCP get_invocation tool. The answer is the same one a same-key retry
// gets, so a lookup and a retry can never disagree.

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import type { AgentActor } from "@/lib/supabase/gateway-actor";
import {
  fail,
  internalError,
  type InvocationRow,
  type InvokeServiceResult,
} from "./errors";
import { replayResult } from "./replay";

const INVOCATION_COLUMNS =
  "id, request_id, service_id, input_hash, status, failure_reason, completed_at, " +
  "output_stored, provider_accepted_at, progress_percent, estimated_completion_at, " +
  "provider_message, agent_owner_id";

/**
 * The recorded outcome of one of the owner's invocations. Any agent of the
 * owner can look it up, since the balance it was charged to is shared.
 * Another owner's invocation is reported as missing: there is nothing to
 * learn about it, including that it exists.
 *
 * A successful lookup counts as a read of the output, like a retry.
 */
export async function lookupInvocation({
  actor,
  invocationId,
  requestId,
}: {
  actor: AgentActor;
  invocationId: string;
  requestId: string;
}): Promise<InvokeServiceResult> {
  const { data: row, error } = await adminClient()
    .from("invocations")
    .select(INVOCATION_COLUMNS)
    .eq("id", invocationId)
    .maybeSingle<InvocationRow & { agent_owner_id: string }>();

  if (error) {
    console.error("[gateway] invocation lookup failed", {
      requestId,
      invocationId,
      error,
    });
    reportError(error, {
      where: "gateway.invocation_lookup",
      ownerId: actor.ownerId,
      agentId: actor.agentId,
      requestId,
      invocationId,
    });
    return internalError(requestId);
  }

  if (!row || row.agent_owner_id !== actor.ownerId) {
    return fail(requestId, 404, "not_found", "No such invocation.");
  }

  return await replayResult(row);
}
