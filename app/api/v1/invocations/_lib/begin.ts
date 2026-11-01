// Creating the invocation row and holding its credits, in one transaction.

import { createFundingLink } from "@/lib/payments/funding-link";
import { type InvokeContext, reportGatewayError } from "./context";
import {
  BEGIN_ERRORS,
  fail,
  insufficientFunds,
  internalError,
  type InvocationRow,
  type InvokeFailure,
  LIMIT_MESSAGES,
} from "./errors";

type BeginError = { message: string; details?: string | null };

/**
 * The new row, with its credits held, or why it couldn't be written.
 *
 * The hold re-checks funds and limits under a lock, so it can still refuse a
 * call the funding check passed: a concurrent call took the credits first, or
 * the limits moved. Then no row exists, and a same-key retry starts clean.
 *
 * The row returned belongs to another request when a concurrent call with the
 * same key won the race; the caller replays it.
 */
export async function beginInvocation(
  context: InvokeContext,
  {
    idempotencyKey,
    inputHash,
    priceCredits,
  }: { idempotencyKey: string; inputHash: string; priceCredits: number },
): Promise<InvocationRow | InvokeFailure> {
  const { data, error } = await context.admin
    .rpc("begin_invocation", {
      arg_agent_id: context.actor.agentId,
      arg_service_id: context.serviceId,
      arg_idempotency_key: idempotencyKey,
      arg_request_id: context.requestId,
      arg_input_hash: inputHash,
    })
    .single<InvocationRow>();

  if (data && !error) return data;

  return (error && refusedBegin(context, error, priceCredits)) ??
    unexpectedBeginFailure(context, error);
}

/** The agent-facing answer for an exception begin_invocation raises on purpose. */
function refusedBegin(
  context: InvokeContext,
  error: BeginError,
  priceCredits: number,
): InvokeFailure | null {
  const { requestId } = context;

  const known = BEGIN_ERRORS[error.message];
  if (known) return fail(requestId, known.status, known.code, known.message);

  if (error.message === "insufficient_funds") {
    // The shortfall rides in DETAIL as a bare integer.
    const shortfall = Number.parseInt(error.details ?? "", 10);
    const shortfallCredits = Number.isFinite(shortfall) ? shortfall : priceCredits;
    return insufficientFunds(
      requestId,
      shortfallCredits,
      createFundingLink({ ownerId: context.actor.ownerId, shortfallCredits }),
    );
  }

  if (error.message in LIMIT_MESSAGES) {
    return fail(requestId, 403, "forbidden", LIMIT_MESSAGES[error.message]);
  }

  return null;
}

function unexpectedBeginFailure(
  context: InvokeContext,
  error: BeginError | null,
): InvokeFailure {
  reportGatewayError(
    context,
    "begin_invocation",
    "begin_invocation failed",
    error ?? new Error("begin_invocation returned no row"),
  );
  return internalError(context.requestId);
}
