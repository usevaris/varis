// Ending a call: settling the ledger, finishing the row, and storing the
// output, in one transaction, then answering the agent.
//
// finish_invocation does all three at once, so a call is never marked
// successful with nobody paid, or paid with the row still running. If it
// fails, the row stays processing and the sweeper releases the hold.

import { encryptOutput } from "@/lib/crypto/output-encryption";
import { type InvokeContext, reportGatewayError } from "./context";
import {
  fail,
  FAILURE_RESPONSES,
  type InvocationRow,
  type InvokeServiceResult,
} from "./errors";
import type { ProviderResult } from "./provider";

/** Every first answer except `started`, which accepts the call instead. */
type Outcome = Exclude<ProviderResult["outcome"], { status: "started" }>;

export type FinalResult = Omit<ProviderResult, "outcome"> & { outcome: Outcome };

/**
 * The finished row, or null when finish_invocation failed. The failure is
 * reported here; the agent still gets the true outcome.
 *
 * This response is the output's first read, so it's kept for an hour, for a
 * retry after a lost response. One too large to store is still returned this
 * once.
 */
export async function finishInvocation(
  context: InvokeContext,
  invocationId: string,
  { outcome, providerStatusCode, startedAt, completedAt }: FinalResult,
): Promise<InvocationRow | null> {
  const encrypted = outcome.status === "success"
    ? encryptOutput(outcome.payload)
    : null;

  const { data, error } = await context.admin
    .rpc("finish_invocation", {
      arg_invocation_id: invocationId,
      arg_status: outcome.status,
      arg_failure_reason: outcome.status === "failed" ? outcome.reason : null,
      arg_provider_status_code: providerStatusCode,
      arg_provider_started_at: startedAt?.toISOString() ?? null,
      arg_provider_completed_at: completedAt?.toISOString() ?? null,
      arg_output_ciphertext: encrypted?.ciphertext ?? null,
      arg_output_key_version: encrypted?.keyVersion ?? null,
      // Returned in this response, so this is its first read.
      arg_output_delivered: true,
      arg_keep_if_accepted: mayLoseToAcceptance(outcome),
    })
    .single<InvocationRow>();

  if (data && !error) return data;

  // The row and its hold stay processing until the sweeper fails them, so
  // the consumer's credits are only briefly unavailable.
  reportGatewayError(
    context,
    "finish_invocation",
    "FINISH_INVOCATION FAILED, row left for the sweeper",
    error ?? new Error("finish_invocation returned no row"),
    {
      invocationId,
      details: {
        outcome: outcome.status === "failed" ? outcome.reason : "success",
      },
    },
  );
  return null;
}

/**
 * Only an answer the provider might have sent after accepting the call can
 * lose to its own `started`: a success, a 2xx with the wrong shape, or no
 * answer in time.
 */
function mayLoseToAcceptance(outcome: Outcome): boolean {
  return outcome.status === "success" ||
    outcome.reason === "schema_violation" ||
    outcome.reason === "timeout";
}

/** The answer for a call this request ran and finished. */
export function finishedResult(
  context: InvokeContext,
  invocationId: string,
  outcome: Outcome,
  finished: InvocationRow | null,
): InvokeServiceResult {
  if (outcome.status === "failed") {
    const failure = FAILURE_RESPONSES[outcome.reason];
    return fail(context.requestId, failure.status, failure.code, failure.message, {
      invocationId,
    });
  }

  return {
    ok: true,
    requestId: context.requestId,
    invocationId,
    output: outcome.payload,
    completedAt: finished?.completed_at ?? new Date().toISOString(),
  };
}
