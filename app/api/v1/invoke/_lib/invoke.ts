// app/api/v1/invoke/_lib/invoke.ts
//
// The execution gateway. One agent call becomes at most one invocations row,
// at most one provider request, and at most two transaction rows.
//
// ORDER IS THE DESIGN:
//
//   parse, authenticate, validate input   nothing written, nothing charged
//   check_invocation_allowed              nothing written, nothing charged
//   begin_invocation                      the invocations row exists
//   hold_invocation_credits               credits reserved
//   call the provider                     the only outbound request
//   settle or release the hold            money is final
//   complete_invocation                   the row is final
//
// The funding gate sits BEFORE begin_invocation on purpose. Invocations are
// visible to the provider as well as the consumer, and a consumer's empty
// balance has no business appearing in a provider's service log or dragging
// down their success rate.
//
// The ledger settles BEFORE complete_invocation. If the process dies between
// them the row stays `processing` and the sweeper expires it, which is a
// cosmetic inconsistency. The other order would leave a call marked successful
// with nobody paid, which is not.

import { describeErrors, validatorsFor } from "@/lib/gateway/validators";
import { adminClient } from "@/lib/supabase/admin";
import { requireAgent } from "@/lib/supabase/gateway-actor";
import {
  apiInsufficientFunds,
  apiSuccess,
  newRequestId,
} from "@/lib/api/response";
import {
  BEGIN_ERRORS,
  fail,
  FAILURE_RESPONSES,
  internalError,
  type InvocationRow,
  LIMIT_MESSAGES,
  replayResponse,
} from "./errors";
import { callProvider } from "./provider";
import { VARIS_APP_URL } from "@/lib/constants";

// TODO weekend 6: a short-lived signed link scoped to the owner, so an agent
// can hand its owner a URL that needs no sign-in. Until that endpoint exists,
// the dashboard is the honest answer.
const FUNDING_URL = `${VARIS_APP_URL}/dashboard/billing`;

type ServiceRow = {
  id: string;
  status: string;
  endpoint_url: string;
  method: "GET" | "POST";
  input_schema: unknown;
  output_schema: unknown;
  content_hash: string | null;
};

type AllowedRow = {
  allowed: boolean;
  reason: string | null;
  price_credits: number;
  shortfall_credits: number;
};

export async function POST(request: Request) {
  const requestId = newRequestId();
  const admin = adminClient();

  // 1. Parse ---------------------------------------------------------------

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail(
      requestId,
      400,
      "invalid_request",
      "The request body must be valid JSON.",
    );
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return fail(
      requestId,
      400,
      "invalid_request",
      "The request body must be a JSON object.",
    );
  }

  const { service_id: serviceId } = body as { service_id?: unknown };
  if (typeof serviceId !== "string" || serviceId.length === 0) {
    return fail(requestId, 400, "invalid_request", "service_id is required.");
  }

  // A service that takes no input needs none: a missing input is {}. It
  // still goes through schema validation below, so a service with required
  // fields rejects it with the fields named.
  const input = "input" in body ? (body as { input: unknown }).input : {};

  const idempotencyKey = request.headers.get("idempotency-key")?.trim();
  if (!idempotencyKey) {
    return fail(
      requestId,
      400,
      "invalid_request",
      "The Idempotency-Key header is required.",
    );
  }

  // 2. Authenticate ---------------------------------------------------------

  const auth = await requireAgent(request.headers);
  if (!auth.ok) {
    const code = auth.status === 403
      ? "forbidden"
      : auth.status === 500
      ? "internal_error"
      : "unauthorized";
    return fail(requestId, auth.status, code, auth.message);
  }
  const { actor } = auth;

  // 3. Load the service and validate the input ------------------------------

  const { data: service, error: serviceError } = await admin
    .from("services")
    .select(
      "id, status, endpoint_url, method, input_schema, output_schema, content_hash",
    )
    .eq("id", serviceId)
    .maybeSingle<ServiceRow>();

  if (serviceError) {
    console.error("[gateway] service lookup failed", {
      requestId,
      serviceId,
      serviceError,
    });
    return internalError(requestId);
  }

  if (!service) {
    return fail(requestId, 404, "not_found", "Service not found.");
  }

  if (service.status !== "published") {
    return fail(
      requestId,
      409,
      "service_not_invocable",
      "This service is not published and cannot be invoked.",
    );
  }

  let validators;
  try {
    validators = validatorsFor(service);
  } catch (err) {
    // The provider's declared schema does not compile, so no call could ever
    // succeed. Their fault, hence provider_error rather than a 400.
    console.error("[gateway] service schema does not compile", {
      requestId,
      serviceId,
      err,
    });
    return fail(
      requestId,
      502,
      "provider_error",
      "This service's schema is invalid. The provider must fix it.",
    );
  }

  if (!validators.input(input)) {
    return fail(
      requestId,
      400,
      "input_schema_violation",
      "input does not match the service's expected input schema.",
      { details: describeErrors(validators.input.errors) },
    );
  }

  // 4. Can this call be funded? ---------------------------------------------
  //
  // Read-only and unlocked, so it is check-then-act and two concurrent calls
  // can both pass. hold_invocation_credits re-checks under a lock and is the
  // authoritative decision. This exists to reject the common case without
  // writing any row at all.

  const { data: allowedRows, error: allowedError } = await admin.rpc(
    "check_invocation_allowed",
    { arg_agent_id: actor.agentId, arg_service_id: serviceId },
  );

  if (allowedError) {
    console.error("[gateway] check_invocation_allowed failed", {
      requestId,
      allowedError,
    });
    return internalError(requestId);
  }

  const allowed = (Array.isArray(allowedRows) ? allowedRows[0] : allowedRows) as
    | AllowedRow
    | null;

  if (!allowed?.allowed) {
    if (allowed?.reason === "insufficient_funds") {
      return apiInsufficientFunds(
        requestId,
        allowed.shortfall_credits,
        FUNDING_URL,
      );
    }
    if (allowed?.reason && allowed.reason in LIMIT_MESSAGES) {
      return fail(requestId, 403, "forbidden", LIMIT_MESSAGES[allowed.reason]);
    }
    console.error("[gateway] check_invocation_allowed returned no verdict", {
      requestId,
      allowed,
    });
    return internalError(requestId);
  }

  // 5. Begin, or detect a replay --------------------------------------------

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
      return fail(requestId, known.status, known.code, known.message);
    }
    console.error("[gateway] begin_invocation failed", {
      requestId,
      beginError,
    });
    return internalError(requestId);
  }

  if (invocation.request_id !== requestId) {
    return replayResponse(invocation);
  }

  // 6. Reserve the credits --------------------------------------------------
  //
  // A free service returns null and writes nothing.

  const { error: holdError } = await admin.rpc("hold_invocation_credits", {
    arg_invocation_id: invocation.id,
  });

  if (holdError) {
    // The pre-check passed and this did not, so either a concurrent call took
    // the credits first or the limits moved underneath us. Rare and real.
    //
    // The invocation row is left `processing` for the sweeper rather than
    // completed: none of the failure reasons describe "we could not fund it",
    // and inventing one would corrupt the provider's success rate for
    // something the provider never saw.
    console.warn("[gateway] hold failed after pre-check passed", {
      requestId,
      invocationId: invocation.id,
      holdError,
    });

    if (holdError.message === "insufficient_funds") {
      // The shortfall rides in DETAIL as a bare integer.
      const shortfall = Number.parseInt(holdError.details ?? "", 10);
      return apiInsufficientFunds(
        requestId,
        Number.isFinite(shortfall) ? shortfall : allowed.price_credits,
        FUNDING_URL,
      );
    }
    if (holdError.message in LIMIT_MESSAGES) {
      return fail(
        requestId,
        403,
        "forbidden",
        LIMIT_MESSAGES[holdError.message],
      );
    }
    return internalError(requestId, invocation.id);
  }

  // 7. Call the provider ----------------------------------------------------

  let result;
  try {
    result = await callProvider({
      requestId,
      invocationId: invocation.id,
      endpointUrl: service.endpoint_url,
      method: service.method,
      input,
      inputSchema: service.input_schema,
      validateOutput: (payload) => validators.output(payload) as boolean,
      outputErrors: () => validators.output.errors,
    });
  } catch (err) {
    // Signing or query encoding failed: a gateway fault with no failure_reason
    // that fits. The hold stays open and the sweeper releases it.
    console.error("[gateway] SIGNING FAILED, invocation left processing", {
      requestId,
      invocationId: invocation.id,
      err,
    });
    return internalError(requestId, invocation.id);
  }

  const { outcome, providerStatusCode, startedAt, completedAt } = result;

  // 8. Settle or release ----------------------------------------------------
  //
  // Money first. settle_invocation writes the consumer's settlement and the
  // provider's earning in one statement; fail_invocation_credits releases the
  // hold and writes no earning, because nothing was delivered.

  try {
    const { error } = outcome.status === "success"
      ? await admin.rpc("settle_invocation", {
        arg_invocation_id: invocation.id,
      })
      : await admin.rpc("fail_invocation_credits", {
        arg_invocation_id: invocation.id,
      });
    if (error) throw error;
  } catch (err) {
    // The agent still gets the true outcome. The hold stays open until the
    // sweeper releases it, so the consumer's credits are not lost, only
    // briefly unavailable.
    console.error("[gateway] LEDGER SETTLEMENT FAILED, hold left open", {
      requestId,
      invocationId: invocation.id,
      outcome: outcome.status === "failed" ? outcome.reason : "success",
      err,
    });
  }

  // 9. Record the outcome ---------------------------------------------------

  try {
    const { error } = await admin.rpc("complete_invocation", {
      arg_invocation_id: invocation.id,
      arg_status: outcome.status,
      arg_failure_reason: outcome.status === "failed" ? outcome.reason : null,
      arg_provider_status_code: providerStatusCode,
      arg_provider_started_at: startedAt.toISOString(),
      arg_provider_completed_at: completedAt.toISOString(),
    });
    if (error) throw error;
  } catch (err) {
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

  // 10. Respond -------------------------------------------------------------

  if (outcome.status === "failed") {
    const failure = FAILURE_RESPONSES[outcome.reason];
    return fail(requestId, failure.status, failure.code, failure.message, {
      invocationId: invocation.id,
    });
  }

  return apiSuccess(
    { invocation_id: invocation.id, output: outcome.payload },
    requestId,
  );
}
