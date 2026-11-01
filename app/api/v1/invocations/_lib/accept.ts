// Recording that the provider accepted the call and will finish later, from
// its `202 started` first answer.

import { type InvokeContext, reportGatewayError } from "./context";
import type { InvocationRow, InvokeServiceResult } from "./errors";
import type { ProviderResult } from "./provider";
import { inProgressResult, replayResult } from "./replay";

type Started = Extract<ProviderResult["outcome"], { status: "started" }>;

/**
 * The agent's answer once the provider accepted the call: in progress, or
 * the outcome a notification already recorded, when the provider finished
 * before the gateway got here.
 *
 * A failure to record the acceptance is reported, and the agent still hears
 * the call is running. The row is then unaccepted, so the sweeper fails it
 * with timeout after five minutes unless a notification accepts it first.
 */
export async function acceptInvocation(
  context: InvokeContext,
  invocation: InvocationRow,
  { etaSeconds, message }: Started,
): Promise<InvokeServiceResult> {
  const { data, error } = await context.admin
    .rpc("accept_invocation", {
      arg_invocation_id: invocation.id,
      arg_estimated_completion_at: etaSeconds === null
        ? null
        : new Date(Date.now() + etaSeconds * 1000).toISOString(),
      arg_provider_message: message,
    })
    .single<InvocationRow>();

  if (error || !data) {
    reportGatewayError(
      context,
      "accept_invocation",
      "accept_invocation failed",
      error ?? new Error("accept_invocation returned no row"),
      { invocationId: invocation.id },
    );
    return inProgressResult(invocation, { replayed: false });
  }

  if (data.status !== "processing") return await replayResult(data);
  return inProgressResult(data, { replayed: false });
}
