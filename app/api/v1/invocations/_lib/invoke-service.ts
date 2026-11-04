// app/api/v1/invocations/_lib/invoke-service.ts
//
// The execution gateway. One agent call becomes at most one invocations row,
// at most one provider request, and at most two transaction rows.
//
// The caller has already parsed the request and authenticated the agent: the
// REST route from HTTP headers and body, the MCP server from a tool call. This
// takes over from there and returns an outcome, never a Response, so both
// surfaces share every rule below.
//
// ORDER IS THE DESIGN. Each step lives in its own module:
//
//   replayPreviousCall        replay.ts    a replay ends here, nothing else runs
//   loadInvocableService      service.ts   nothing written, nothing charged
//   checkFunding              funding.ts   nothing written, nothing charged
//   beginInvocation           begin.ts     the row exists and the credits are
//                                          held, in one transaction
//   issueNotificationToken    notification-token.ts
//                                          the provider's credential for
//                                          reporting on this call
//   callProviderForInvocation call.ts      the only outbound request
//   acceptInvocation          accept.ts    a `202 started` answer: the call
//                                          runs on, and the agent polls
//   finishInvocation          finish.ts    money, row, and output are final,
//                                          in one transaction
//
// The replay lookup runs FIRST, before the input, the service, or the funds
// are checked. A retry of a call that already ran gets its recorded outcome
// even if the agent is now at its limit or the service was unpublished since.
// The input fingerprint keeps a different input from collecting it.
//
// The funding check sits BEFORE begin_invocation on purpose: a consumer's
// empty balance has no business in a provider's service log. For the same
// reason begin_invocation holds the credits itself: a hold that fails rolls
// the row back with it.

import { hashInput } from "@/lib/crypto/input-hash";
import { adminClient } from "@/lib/supabase/admin";
import type { AgentActor } from "@/lib/supabase/gateway-actor";
import { acceptInvocation } from "./accept";
import { beginInvocation } from "./begin";
import { callProviderForInvocation, gatewayErrorResult } from "./call";
import { type InvokeContext, invokeContext, reportGatewayError } from "./context";
import {
  internalError,
  type InvokeFailure,
  type InvokeServiceResult,
  isFailure,
} from "./errors";
import { checkFunding } from "./funding";
import { finishedResult, finishInvocation } from "./finish";
import { issueNotificationToken } from "./notification-token";
import { inProgressResult, replayPreviousCall, replayResult } from "./replay";
import { loadInvocableService } from "./service";

/**
 * Runs one agent call end to end: validate, fund, call the provider, settle,
 * record. `input` is whatever the caller sent; a missing input is {} by the
 * time it arrives here. `requestId` is the caller's, so an error raised while
 * parsing and one raised here carry the same id.
 */
export async function invokeService({
  actor,
  serviceId,
  input,
  idempotencyKey,
  requestId,
}: {
  actor: AgentActor;
  serviceId: string;
  input: unknown;
  idempotencyKey: string;
  requestId: string;
}): Promise<InvokeServiceResult> {
  const context = invokeContext(adminClient(), actor, serviceId, requestId);

  const inputHash = fingerprintInput(context, input);
  if (isFailure(inputHash)) return inputHash;

  const replay = await replayPreviousCall(context, idempotencyKey, input);
  if (replay) return replay;

  const invocable = await loadInvocableService(context, input);
  if (isFailure(invocable)) return invocable;

  const allowed = await checkFunding(context);
  if (isFailure(allowed)) return allowed;

  const invocation = await beginInvocation(context, {
    idempotencyKey,
    inputHash,
    priceCredits: allowed.price_credits,
  });
  if (isFailure(invocation)) return invocation;

  // Lost the race against a concurrent call with the same key.
  if (invocation.request_id !== requestId) {
    return await replayResult(invocation);
  }

  // Without a token the provider couldn't report back, so the call isn't
  // made: it fails as gateway_error and the hold is released.
  const notificationToken = await issueNotificationToken(context, invocation.id);
  const result = notificationToken
    ? await callProviderForInvocation(
      context,
      invocation,
      invocable,
      input,
      notificationToken,
    )
    : gatewayErrorResult();

  const { outcome } = result;
  if (outcome.status === "started") {
    return await acceptInvocation(context, invocation, outcome);
  }

  const finished = await finishInvocation(context, invocation.id, {
    ...result,
    outcome,
  });

  // A `started` notification accepted the call before this answer came: the
  // answer isn't the result, and the call is still running (D26).
  if (finished?.status === "processing") {
    return inProgressResult(finished, { replayed: false });
  }

  return finishedResult(context, invocation.id, outcome, finished);
}

/** The keyed fingerprint stored with the row, so a retry can be matched. */
function fingerprintInput(
  context: InvokeContext,
  input: unknown,
): string | InvokeFailure {
  try {
    return hashInput(input);
  } catch (err) {
    reportGatewayError(context, "hash_input", "input hash failed", err);
    return internalError(context.requestId);
  }
}
