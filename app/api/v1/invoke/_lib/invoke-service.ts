// app/api/v1/invoke/_lib/invoke-service.ts
//
// The execution gateway. One agent call becomes at most one invocations row,
// at most one provider request, and at most two transaction rows.
//
// The caller has already parsed the request and authenticated the agent: the
// REST route from HTTP headers and body, the MCP server from a tool call. This
// takes over from there and returns an outcome, never a Response, so both
// surfaces share every rule below.
//
// ORDER IS THE DESIGN:
//
//   validate input                        nothing written, nothing charged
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
import { reportError } from "@/lib/error-reporting";
import type { AgentActor } from "@/lib/supabase/gateway-actor";
import {
  BEGIN_ERRORS,
  fail,
  FAILURE_RESPONSES,
  insufficientFunds,
  internalError,
  type InvocationRow,
  type InvokeServiceResult,
  LIMIT_MESSAGES,
  replayResult,
} from "./errors";
import { callProvider } from "./provider";
import { createFundingLink } from "@/lib/payments/funding-link";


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
  const admin = adminClient();
  // Tags for reportError. Expected outcomes (a 4xx, a provider failure) are
  // never reported: they land in invocations already.
  const ids = {
    ownerId: actor.ownerId,
    agentId: actor.agentId,
    serviceId,
    requestId,
  };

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
    reportError(serviceError, { where: "gateway.service_lookup", ...ids });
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
    // Publishing validates the schema, so this is a hole in that check.
    reportError(err, { where: "gateway.schema_compile", ...ids });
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
    reportError(allowedError, {
      where: "gateway.check_invocation_allowed",
      ...ids,
    });
    return internalError(requestId);
  }

  const allowed = (Array.isArray(allowedRows) ? allowedRows[0] : allowedRows) as
    | AllowedRow
    | null;

  if (!allowed?.allowed) {
    if (allowed?.reason === "insufficient_funds") {
      // An owner's first paid call earns its first-action grant, when the
      // grant covers the call. The agent retries with the same key: nothing
      // was written for this attempt, so the retry starts clean.
      const granted = await grantFirstInvocationCredits(
        actor.ownerId,
        allowed.price_credits,
        requestId,
        ids,
      );
      const shortfallCredits = granted > 0 ? 0 : allowed.shortfall_credits;
      return insufficientFunds(
        requestId,
        shortfallCredits,
        createFundingLink({ ownerId: actor.ownerId, shortfallCredits }),
        granted,
      );
    }
    if (allowed?.reason && allowed.reason in LIMIT_MESSAGES) {
      return fail(requestId, 403, "forbidden", LIMIT_MESSAGES[allowed.reason]);
    }
    console.error("[gateway] check_invocation_allowed returned no verdict", {
      requestId,
      allowed,
    });
    reportError(new Error("check_invocation_allowed returned no verdict"), {
      where: "gateway.check_invocation_allowed",
      ...ids,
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
    reportError(beginError ?? new Error("begin_invocation returned no row"), {
      where: "gateway.begin_invocation",
      ...ids,
    });
    return internalError(requestId);
  }

  if (invocation.request_id !== requestId) {
    return replayResult(invocation);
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
      const shortfallCredits = Number.isFinite(shortfall)
        ? shortfall
        : allowed.price_credits;
      return insufficientFunds(
        requestId,
        shortfallCredits,
        createFundingLink({ ownerId: actor.ownerId, shortfallCredits }),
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
    reportError(holdError, {
      where: "ledger.hold_invocation_credits",
      ...ids,
      invocationId: invocation.id,
    });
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
    reportError(err, {
      where: "gateway.sign_request",
      ...ids,
      invocationId: invocation.id,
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
    reportError(err, {
      where: outcome.status === "success"
        ? "ledger.settle_invocation"
        : "ledger.fail_invocation_credits",
      ...ids,
      invocationId: invocation.id,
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
    reportError(err, {
      where: "gateway.complete_invocation",
      ...ids,
      invocationId: invocation.id,
    });
  }

  // 10. Respond -------------------------------------------------------------

  if (outcome.status === "failed") {
    const failure = FAILURE_RESPONSES[outcome.reason];
    return fail(requestId, failure.status, failure.code, failure.message, {
      invocationId: invocation.id,
    });
  }

  return {
    ok: true,
    requestId,
    invocationId: invocation.id,
    output: outcome.payload,
  };
}

/**
 * The owner's first-action grant for a first paid call, or 0. A failure here
 * costs the owner the grant on this attempt, not the call: the agent still
 * gets the plain insufficient-funds answer and its funding link.
 */
async function grantFirstInvocationCredits(
  ownerId: string,
  chargeCredits: number,
  requestId: string,
  ids: Record<string, string>,
): Promise<number> {
  const { data, error } = await adminClient().rpc(
    "grant_first_invocation_credits",
    { arg_owner_id: ownerId, arg_charge_credits: chargeCredits },
  );
  if (error) {
    console.error("[gateway] grant_first_invocation_credits failed", {
      requestId,
      error,
    });
    reportError(error, { where: "gateway.grant_first_invocation_credits", ...ids });
    return 0;
  }
  return typeof data === "number" ? data : 0;
}
