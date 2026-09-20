// The one outbound request, and the mapping from whatever comes back to a
// recorded failure reason.
//
// Separated from the flow because this is the only part that touches a machine
// Varis does not control, and it is where every unusual case lives.

import { VARIS_API_BASE_URL } from "@/lib/constants";
import { signRequest } from "@/lib/crypto/signing";
import type { FailureReason } from "./errors";

/** How long the provider has to answer, body included. */
const PROVIDER_TIMEOUT_MS = 30_000;

/** Provider error bodies are logged, never returned, and truncated to this. */
const MAX_LOGGED_BODY_CHARS = 2_000;

const USER_AGENT = `Varis-Gateway/1 (+${VARIS_API_BASE_URL})`;

export type ProviderResult = {
  outcome:
    | { status: "success"; payload: unknown }
    | { status: "failed"; reason: FailureReason };
  providerStatusCode: number | null;
  startedAt: Date;
  completedAt: Date;
};

function truncate(text: string) {
  return text.length > MAX_LOGGED_BODY_CHARS
    ? `${text.slice(0, MAX_LOGGED_BODY_CHARS)}…`
    : text;
}

/**
 * Signs and sends the call, then judges the answer.
 *
 * The provider's raw body never leaves this function. It is logged for
 * debugging and dropped, because forwarding it would hand an agent whatever a
 * misbehaving provider decided to put in an error page.
 *
 * Throws only if signing fails, which is a gateway fault rather than the
 * provider's and has no failure_reason that fits.
 */
export async function callProvider(args: {
  requestId: string;
  invocationId: string;
  endpointUrl: string;
  input: unknown;
  validateOutput: (payload: unknown) => boolean;
  outputErrors: () => unknown;
}): Promise<ProviderResult> {
  const { requestId, invocationId, endpointUrl, input } = args;

  // Signed once, over the exact bytes sent. Re-serializing would change key
  // order and the provider's verification would fail.
  const rawBody = JSON.stringify(input);
  const signedHeaders = signRequest(rawBody);

  const startedAt = new Date();
  let providerStatusCode: number | null = null;

  try {
    const response = await fetch(endpointUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
        "X-Varis-Request-Id": requestId,
        ...signedHeaders,
      },
      body: rawBody,
      // A redirect is a non-2xx answer, not an instruction to post elsewhere.
      // Following one would send a signed body to a host the provider never
      // registered.
      redirect: "manual",
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });

    providerStatusCode = response.status;
    const text = await response.text();

    if (!response.ok) {
      console.warn("[gateway] provider returned non-2xx", {
        requestId,
        invocationId,
        status: response.status,
        body: truncate(text),
      });
      // 408 and 504 are the provider saying it ran out of time, which is a
      // timeout however it is delivered. The distinction matters because
      // failure reasons drive automatic reversal.
      const reason: FailureReason =
        response.status === 408 || response.status === 504
          ? "timeout"
          : "provider_error";
      return {
        outcome: { status: "failed", reason },
        providerStatusCode,
        startedAt,
        completedAt: new Date(),
      };
    }

    let payload: unknown;
    let parsed = true;
    try {
      payload = JSON.parse(text);
    } catch {
      parsed = false;
    }

    // A 200 carrying the wrong shape is a failure. The provider has not
    // delivered, whatever status code it chose.
    if (!parsed || !args.validateOutput(payload)) {
      console.warn("[gateway] provider output violates schema", {
        requestId,
        invocationId,
        errors: parsed ? args.outputErrors() : "body is not JSON",
        body: truncate(text),
      });
      return {
        outcome: { status: "failed", reason: "schema_violation" },
        providerStatusCode,
        startedAt,
        completedAt: new Date(),
      };
    }

    return {
      outcome: { status: "success", payload },
      providerStatusCode,
      startedAt,
      completedAt: new Date(),
    };
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    const timedOut = name === "TimeoutError" || name === "AbortError";
    console.warn("[gateway] provider request failed", {
      requestId,
      invocationId,
      timedOut,
      err,
    });
    return {
      outcome: {
        status: "failed",
        reason: timedOut ? "timeout" : "provider_error",
      },
      providerStatusCode,
      startedAt,
      completedAt: new Date(),
    };
  }
}
