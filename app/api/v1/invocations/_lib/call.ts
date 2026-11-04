// Calling the provider for a begun invocation. A failure on Varis's side
// becomes a recorded outcome, so the flow always reaches finish_invocation.

import { type InvokeContext, reportGatewayError } from "./context";
import type { InvocationRow } from "./errors";
import { callProvider, type ProviderResult } from "./provider";
import type { InvocableService } from "./service";

export async function callProviderForInvocation(
  context: InvokeContext,
  invocation: InvocationRow,
  { service, validators }: InvocableService,
  input: unknown,
  notificationToken: string,
): Promise<ProviderResult> {
  try {
    return await callProvider({
      requestId: context.requestId,
      invocationId: invocation.id,
      notificationToken,
      endpointUrl: service.endpoint_url,
      method: service.method,
      input,
      inputSchema: service.input_schema,
      validateOutput: (payload) => validators.output(payload) as boolean,
      outputErrors: () => validators.output.errors,
    });
  } catch (err) {
    // Signing or query encoding failed: the provider was never called. The
    // call fails as gateway_error, so finish_invocation releases the hold and
    // the provider's metrics never count it.
    reportGatewayError(
      context,
      "sign_request",
      "SIGNING FAILED, failing as gateway_error",
      err,
      { invocationId: invocation.id },
    );
    return gatewayErrorResult();
  }
}

/**
 * The outcome for a call Varis failed before the provider was called. The
 * hold is released, and the provider's metrics never count it.
 */
export function gatewayErrorResult(): ProviderResult {
  return {
    outcome: { status: "failed", reason: "gateway_error" },
    providerStatusCode: null,
    startedAt: null,
    completedAt: null,
  };
}
