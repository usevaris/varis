import { randomUUID } from "node:crypto";
import { resolveGatewayActor } from "@/lib/supabase/gateway-actor";
import { VARIS_API_BASE_URL } from "@/lib/constants";
import { signRequest } from "@/lib/crypto/signing";
import { describeErrors, validatorsFor } from "@/lib/gateway/validators";
import { adminClient } from "@/lib/supabase/admin";

/**
 * The execution gateway. One agent call becomes one invocations row and at
 * most one provider request.
 *
 * Order matters. Anything that can reject the call without the provider
 * (auth, input validation) runs before begin_invocation, so a rejected call
 * writes no row. After begin_invocation, every path ends in
 * complete_invocation, or leaves the row to the sweeper if that write fails.
 *
 * No money moves here yet. Balance checks and holds arrive in weekend 5.
 */

/** How long the provider has to answer, body included. */
const PROVIDER_TIMEOUT_MS = 30_000;

/** Provider error bodies are logged, never returned, and truncated to this. */
const MAX_LOGGED_BODY_CHARS = 2_000;

const USER_AGENT = `Varis-Gateway/1 (+${VARIS_API_BASE_URL})`;

type FailureReason = "provider_error" | "timeout" | "schema_violation";

type ServiceRow = {
  id: string;
  status: string;
  endpoint_url: string;
  input_schema: unknown;
  output_schema: unknown;
  content_hash: string | null;
};

type InvocationRow = {
  id: string;
  request_id: string;
  status: "processing" | "success" | "failed";
  failure_reason: FailureReason | null;
};

type ProviderOutcome =
  | { status: "success"; payload: unknown }
  | { status: "failed"; reason: FailureReason };

/** Agent-facing mapping for each recorded failure reason. */
const FAILURE_RESPONSES: Record<
  FailureReason,
  { status: number; message: string }
> = {
  provider_error: {
    status: 502,
    message: "The provider failed to handle the request.",
  },
  timeout: {
    status: 504,
    message: "The provider did not respond in time.",
  },
  schema_violation: {
    status: 502,
    message: "The provider returned output that does not match its schema.",
  },
};

/** Exceptions raised by begin_invocation, keyed by their message. */
const BEGIN_ERRORS: Record<string, { status: number; message: string }> = {
  idempotency_key_required: {
    status: 400,
    message: "The Idempotency-Key header is required.",
  },
  agent_not_found: { status: 401, message: "Unrecognized credential." },
  agent_revoked: { status: 401, message: "This agent has been revoked." },
  service_not_found: { status: 404, message: "Service not found." },
  service_not_invocable: {
    status: 409,
    message: "This service is not published and not invokable.",
  },
  idempotency_key_reuse: {
    status: 409,
    message: "This Idempotency-Key was already used for a different service.",
  },
};

function json(requestId: string, status: number, body: object) {
  return Response.json(body, {
    status,
    headers: { "X-Varis-Request-Id": requestId },
  });
}

function errorResponse(
  requestId: string,
  invocationId: string | null,
  status: number,
  code: string,
  message: string,
  extra?: { details?: unknown; replayed?: boolean },
) {
  return json(requestId, status, {
    error: {
      code,
      message,
      ...(extra?.details !== undefined && { details: extra.details }),
    },
    request_id: requestId,
    invocation_id: invocationId,
    ...(extra?.replayed && { replayed: true }),
  });
}

function truncate(text: string) {
  return text.length > MAX_LOGGED_BODY_CHARS
    ? `${text.slice(0, MAX_LOGGED_BODY_CHARS)}…`
    : text;
}

/**
 * The outcome recorded on the row a previous call with this Idempotency-Key
 * created. The request_id returned is the original one.
 *
 * The provider payload is not stored, so a replayed success confirms the
 * outcome without repeating the output.
 */
function replayResponse(row: InvocationRow) {
  if (row.status === "processing") {
    return errorResponse(
      row.request_id,
      row.id,
      409,
      "invocation_in_progress",
      "A call with this Idempotency-Key is still in progress.",
      { replayed: true },
    );
  }

  if (row.status === "failed" && row.failure_reason) {
    const failure = FAILURE_RESPONSES[row.failure_reason];
    return errorResponse(
      row.request_id,
      row.id,
      failure.status,
      row.failure_reason,
      failure.message,
      { replayed: true },
    );
  }

  return json(row.request_id, 200, {
    request_id: row.request_id,
    invocation_id: row.id,
    status: "success",
    replayed: true,
  });
}

export async function POST(request: Request) {
  const requestId = `var_req_${randomUUID()}`;

  // 1. Parse --------------------------------------------------------------

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(
      requestId,
      null,
      400,
      "invalid_json",
      "The request body must be valid JSON.",
    );
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return errorResponse(
      requestId,
      null,
      400,
      "invalid_request",
      "The request body must be a JSON object.",
    );
  }

  const { service_id: serviceId } = body as { service_id?: unknown };
  if (typeof serviceId !== "string" || serviceId.length === 0) {
    return errorResponse(
      requestId,
      null,
      400,
      "invalid_request",
      "service_id is required.",
    );
  }

  if (!("input" in body)) {
    return errorResponse(
      requestId,
      null,
      400,
      "invalid_request",
      "input is required.",
    );
  }
  const input = (body as { input: unknown }).input;

  const idempotencyKey = (request.headers.get("idempotency-key") ??
    request.headers.get("Idempotency-Key"))?.trim();

  if (!idempotencyKey) {
    return errorResponse(
      requestId,
      null,
      400,
      "idempotency_key_required",
      "The Idempotency-Key header is required.",
    );
  }

  // 2. Authenticate -------------------------------------------------------

  const auth = await resolveGatewayActor(request.headers.get("authorization"));
  if (!auth.ok) {
    return errorResponse(requestId, null, auth.status, auth.code, auth.message);
  }
  const { actor } = auth;

  // 3. Load the service and validate input --------------------------------

  const admin = adminClient();

  const { data: service, error: serviceError } = await admin
    .from("services")
    .select(
      "id, status, endpoint_url, input_schema, output_schema, content_hash",
    )
    .eq("id", serviceId)
    .maybeSingle<ServiceRow>();

  if (serviceError) {
    console.error("[gateway] service lookup failed", {
      requestId,
      serviceId,
      serviceError,
    });
    return errorResponse(
      requestId,
      null,
      500,
      "internal_error",
      "Something went wrong.",
    );
  }

  if (!service) {
    return errorResponse(
      requestId,
      null,
      404,
      "service_not_found",
      "Service not found.",
    );
  }

  if (service.status !== "published") {
    return errorResponse(
      requestId,
      null,
      409,
      "service_not_invocable",
      "This service is not published and can't be invoked.",
    );
  }

  let validators;
  try {
    validators = validatorsFor(service);
  } catch (err) {
    console.error("[gateway] service schema does not compile", {
      requestId,
      serviceId,
      err,
    });
    return errorResponse(
      requestId,
      null,
      502,
      "service_schema_invalid",
      "This service's schema is invalid. The provider must fix it.",
    );
  }

  if (!validators.input(input)) {
    return errorResponse(
      requestId,
      null,
      400,
      "input_schema_violation",
      "input does not match the service's expected input schema.",
      { details: describeErrors(validators.input.errors) },
    );
  }

  // 4. Begin, or detect a replay ------------------------------------------

  const { data: invocation, error: beginError } = await admin
    .rpc("begin_invocation", {
      arg_agent_id: actor.agentId,
      arg_service_id: serviceId,
      arg_idempotency_key: idempotencyKey,
      arg_request_id: requestId, 
    })
    .single<InvocationRow>();

  if (beginError || !invocation) {
    const known = beginError && BEGIN_ERRORS[beginError.message];
    if (known) {
      return errorResponse(
        requestId,
        null,
        known.status,
        beginError.message,
        known.message,
      );
    }
    console.error("[gateway] begin_invocation failed", {
      requestId,
      beginError,
    });
    return errorResponse(
      requestId,
      null,
      500,
      "internal_error",
      "Something went wrong.",
    );
  }

  if (invocation.request_id !== requestId) {
    return replayResponse(invocation);
  }

  // 5. Call the provider --------------------------------------------------

  // Signed once, over the exact bytes sent.
  const rawBody = JSON.stringify(input);
  let signedHeaders;
  try {
    signedHeaders = signRequest(rawBody);
  } catch (err) {
    // A gateway fault, not the provider's, so no failure_reason fits. The row
    // stays processing and the sweeper expires it.
    console.error("[gateway] SIGNING FAILED, invocation left processing", {
      requestId,
      invocationId: invocation.id,
      err,
    });
    return errorResponse(
      requestId,
      invocation.id,
      500,
      "internal_error",
      "Something went wrong.",
    );
  }

  let outcome: ProviderOutcome;
  let providerStatusCode: number | null = null;
  const providerStartedAt = new Date();

  try {
    const response = await fetch(service.endpoint_url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
        "X-Varis-Request-Id": requestId,
        ...signedHeaders,
      },
      body: rawBody,
      // A redirect is a non-2xx answer, not an instruction to post elsewhere.
      redirect: "manual",
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    providerStatusCode = response.status;
    const text = await response.text();

    // 6. Map the result ---------------------------------------------------

    if (!response.ok) {
      console.warn("[gateway] provider returned non-2xx", {
        requestId,
        invocationId: invocation.id,
        status: response.status,
        body: truncate(text),
      });
      outcome = { status: "failed", reason: "provider_error" };
    } else {
      let payload: unknown;
      let parsed = true;
      try {
        payload = JSON.parse(text);
      } catch {
        parsed = false;
      }

      if (parsed && validators.output(payload)) {
        outcome = { status: "success", payload };
      } else {
        console.warn("[gateway] provider output violates schema", {
          requestId,
          invocationId: invocation.id,
          errors: parsed ? validators.output.errors : "body is not JSON",
          body: truncate(text),
        });
        outcome = { status: "failed", reason: "schema_violation" };
      }
    }
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    const timedOut = name === "TimeoutError" || name === "AbortError";
    console.warn("[gateway] provider request failed", {
      requestId,
      invocationId: invocation.id,
      timedOut,
      err,
    });
    outcome = {
      status: "failed",
      reason: timedOut ? "timeout" : "provider_error",
    };
  }

  const providerCompletedAt = new Date();

  // 7. Record the outcome -------------------------------------------------

  try {
    const { error } = await admin.rpc("complete_invocation", {
      arg_invocation_id: invocation.id,
      arg_status: outcome.status,
      arg_failure_reason: outcome.status === "failed" ? outcome.reason : null,
      arg_provider_status_code: providerStatusCode,
      arg_provider_started_at: providerStartedAt.toISOString(),
      arg_provider_completed_at: providerCompletedAt.toISOString(),
    });
    if (error) throw error;
  } catch (err) {
    // The agent still gets the true outcome. The row stays processing until
    // the sweeper expires it.
    console.error(
      "[gateway] COMPLETE_INVOCATION FAILED, row orphaned for the sweeper",
      {
        requestId,
        invocationId: invocation.id,
        outcome: outcome.status === "failed" ? outcome.reason : "success",
        err,
      },
    );
  }

  // 8. Respond ------------------------------------------------------------

  if (outcome.status === "failed") {
    const failure = FAILURE_RESPONSES[outcome.reason];
    return errorResponse(
      requestId,
      invocation.id,
      failure.status,
      outcome.reason,
      failure.message,
    );
  }

  return json(requestId, 200, {
    request_id: requestId,
    invocation_id: invocation.id,
    output: outcome.payload,
  });
}
