// The one outbound request, and the mapping from whatever comes back to a
// recorded failure reason.
//
// Separated from the flow because this is the only part that touches a machine
// Varis does not control, and it is where every unusual case lives.

import { VARIS_API_BASE_URL } from "@/lib/constants";
import { signRequest } from "@/lib/crypto/signing";
import { toQueryString } from "@/lib/gateway/query-string";
import { resolvesToPublicAddress } from "@/lib/gateway/endpoint-address";
import { isOutputTooLarge } from "@/lib/crypto/output-encryption";
import type { FailureReason } from "./errors";

/** How long the provider has to answer, body included. */
const PROVIDER_TIMEOUT_MS = 30_000;

/** Provider error bodies are logged, never returned, and truncated to this. */
const MAX_LOGGED_BODY_CHARS = 2_000;

/** An ETA past this is dropped: every call ends within 24 hours. */
const MAX_ETA_SECONDS = 86_400;

/** A provider's message to agents is cut to this many characters. */
const MAX_PROVIDER_MESSAGE_CHARS = 160;

const USER_AGENT = `Varis-Gateway/1 (+${VARIS_API_BASE_URL})`;

export type ProviderResult = {
  outcome:
    | { status: "success"; payload: unknown }
    | { status: "failed"; reason: FailureReason }
    // The provider accepted the call and will report on it by notification.
    | { status: "started"; etaSeconds: number | null; message: string | null };
  providerStatusCode: number | null;
  // Null only when the gateway failed before calling the provider.
  startedAt: Date | null;
  completedAt: Date | null;
};

function truncate(text: string) {
  return text.length > MAX_LOGGED_BODY_CHARS
    ? `${text.slice(0, MAX_LOGGED_BODY_CHARS)}…`
    : text;
}

/**
 * The URL, body, and signed parts for one call. GET puts the input in the
 * query string and sends no body; POST sends it as the JSON body.
 *
 * The URL object is built once and both the fetch and the signature read from
 * it, so what is signed is exactly what goes on the wire.
 */
function buildRequest(
  invocationId: string,
  method: "GET" | "POST",
  endpointUrl: string,
  input: unknown,
  inputSchema: unknown,
) {
  const url = new URL(endpointUrl);
  let rawBody = "";

  if (method === "GET") {
    url.search = toQueryString(input, inputSchema);
  } else {
    // Signed once, over the exact bytes sent. Re-serializing would change key
    // order and the provider's verification would fail.
    rawBody = JSON.stringify(input);
  }

  return {
    url,
    rawBody,
    signedHeaders: signRequest({
      invocationId,
      method,
      pathAndQuery: `${url.pathname}${url.search}`,
      rawBody,
    }),
  };
}

/**
 * Signs and sends the call, then judges the answer.
 *
 * The provider's raw body never leaves this function. It is logged for
 * debugging and dropped, because forwarding it would hand an agent whatever a
 * misbehaving provider decided to put in an error page.
 *
 * Throws only if signing or query encoding fails, which is a gateway fault
 * rather than the provider's and has no failure_reason that fits.
 */
export async function callProvider(args: {
  requestId: string;
  invocationId: string;
  notificationToken: string;
  endpointUrl: string;
  method: "GET" | "POST";
  input: unknown;
  inputSchema: unknown;
  validateOutput: (payload: unknown) => boolean;
  outputErrors: () => unknown;
}): Promise<ProviderResult> {
  const { requestId, invocationId, method } = args;

  const { url, rawBody, signedHeaders } = buildRequest(
    invocationId,
    method,
    args.endpointUrl,
    args.input,
    args.inputSchema,
  );

  const startedAt = new Date();
  let providerStatusCode: number | null = null;

  // Checked on every call, not only at publish: DNS can change after publish,
  // and a member can write endpoint_url without the publish checks. See
  // lib/gateway/endpoint-address.ts.
  if (!(await resolvesToPublicAddress(url.hostname))) {
    console.warn("[gateway] provider endpoint is not a public address", {
      requestId,
      invocationId,
      hostname: url.hostname,
    });
    return {
      outcome: { status: "failed", reason: "provider_error" },
      providerStatusCode,
      startedAt,
      completedAt: new Date(),
    };
  }

  try {
    const response = await fetch(url.href, {
      method,
      headers: {
        ...(method === "POST" && { "Content-Type": "application/json" }),
        Accept: "application/json",
        "User-Agent": USER_AGENT,
        "X-Varis-Request-Id": requestId,
        "X-Varis-Invocation-Id": invocationId,
        // Not signed: TLS protects it, and it only works against Varis, for
        // this one invocation.
        "X-Varis-Notification-Token": args.notificationToken,
        ...signedHeaders,
      },
      body: method === "POST" ? rawBody : undefined,
      // A redirect is a non-2xx answer, not an instruction to post elsewhere.
      // Following one would send a signed body to a host the provider never
      // registered.
      redirect: "manual",
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });

    providerStatusCode = response.status;
    const text = await response.text();

    // A 202 is a promise to finish later, and only in Varis's own shape.
    // Anything else in a 202 is a provider bug, not an output.
    if (response.status === 202) {
      const started = readStarted(text);
      if (!started) {
        console.warn("[gateway] provider returned 202 without status started", {
          requestId,
          invocationId,
          body: truncate(text),
        });
      }
      return {
        outcome: started ?? { status: "failed", reason: "provider_error" },
        providerStatusCode,
        startedAt,
        completedAt: new Date(),
      };
    }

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

    // Checked before parsing: Varis couldn't deliver it, whatever its shape.
    if (isOutputTooLarge(text)) {
      console.warn("[gateway] provider output is too large", {
        requestId,
        invocationId,
        bytes: Buffer.byteLength(text, "utf8"),
      });
      return {
        outcome: { status: "failed", reason: "output_too_large" },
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

/**
 * The `started` outcome from a 202 body of `{"status": "started"}`, or null.
 * An invalid eta_seconds or message is dropped rather than failing the call:
 * the provider did accept it.
 */
function readStarted(
  text: string,
): Extract<ProviderResult["outcome"], { status: "started" }> | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null) return null;
  const { status, eta_seconds: eta, message } = body as Record<string, unknown>;
  if (status !== "started") return null;

  return {
    status: "started",
    etaSeconds: Number.isInteger(eta) && (eta as number) >= 0 &&
        (eta as number) <= MAX_ETA_SECONDS
      ? eta as number
      : null,
    message: typeof message === "string" && message.length > 0
      ? message.slice(0, MAX_PROVIDER_MESSAGE_CHARS)
      : null,
  };
}
