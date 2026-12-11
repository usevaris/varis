// Whether a call can be funded, checked before any row is written.
//
// Invocations are visible to the provider as well as the consumer, and a
// consumer's empty balance has no business appearing in a provider's service
// log or dragging down their success rate. So this gate runs before
// begin_invocation, and refuses the common case without writing anything.

import { createFundingLink } from "@/lib/payments/funding-link";
import { type InvokeContext, reportGatewayError } from "./context";
import {
  fail,
  insufficientFunds,
  internalError,
  type InvokeFailure,
  LIMIT_MESSAGES,
} from "./errors";

export type AllowedRow = {
  allowed: boolean;
  reason: string | null;
  price_credits: number;
  shortfall_credits: number;
};

/**
 * The verdict for a call that may go ahead, or why it may not.
 *
 * Read-only and unlocked, so it is check-then-act and two concurrent calls
 * can both pass. begin_invocation's hold re-checks under a lock and is the
 * authoritative decision.
 */
export async function checkFunding(
  context: InvokeContext,
): Promise<AllowedRow | InvokeFailure> {
  const { data, error } = await context.admin.rpc("check_invocation_allowed", {
    arg_agent_id: context.actor.agentId,
    arg_service_id: context.serviceId,
  });

  if (error) {
    reportGatewayError(
      context,
      "check_invocation_allowed",
      "check_invocation_allowed failed",
      error,
    );
    return internalError(context.requestId);
  }

  const allowed = (Array.isArray(data) ? data[0] : data) as AllowedRow | null;
  if (allowed?.allowed) return allowed;
  return await refusal(context, allowed);
}

async function refusal(
  context: InvokeContext,
  allowed: AllowedRow | null,
): Promise<InvokeFailure> {
  const { requestId, actor } = context;

  if (allowed?.reason === "insufficient_funds") {
    const shortfallCredits = allowed.shortfall_credits;
    return insufficientFunds(
      requestId,
      shortfallCredits,
      createFundingLink({ ownerId: actor.ownerId, shortfallCredits }),
    );
  }

  if (allowed?.reason && allowed.reason in LIMIT_MESSAGES) {
    return fail(requestId, 403, "forbidden", LIMIT_MESSAGES[allowed.reason]);
  }

  reportGatewayError(
    context,
    "check_invocation_allowed",
    "check_invocation_allowed returned no verdict",
    new Error("check_invocation_allowed returned no verdict"),
    { details: { allowed } },
  );
  return internalError(requestId);
}
