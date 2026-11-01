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
//   find_invocation_by_key                a replay ends here, nothing else runs
//   validate input                        nothing written, nothing charged
//   check_invocation_allowed              nothing written, nothing charged
//   begin_invocation                      the row exists and the credits are
//                                         held, in one transaction
//   call the provider                     the only outbound request
//   finish_invocation                     money, row, and output are final,
//                                         in one transaction
//
// The replay lookup runs FIRST, before the input, the service, or the funds
// are checked. A retry of a call that already ran gets its recorded outcome
// even if the agent is now at its limit or the service was unpublished since.
// The input fingerprint keeps a different input from collecting it.
//
// The funding gate sits BEFORE begin_invocation on purpose. Invocations are
// visible to the provider as well as the consumer, and a consumer's empty
// balance has no business appearing in a provider's service log or dragging
// down their success rate. For the same reason begin_invocation holds the
// credits itself: a hold that fails rolls the row back with it.
//
// finish_invocation settles the ledger, finishes the row, and stores the
// output in one transaction, so a call is never marked successful with nobody
// paid, or paid with the row still running. If it fails, the row stays
// processing and the sweeper releases the hold.

import { hashInput, inputMatchesHash } from "@/lib/crypto/input-hash";
import { encryptOutput } from "@/lib/crypto/output-encryption";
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
import { callProvider, type ProviderResult } from "./provider";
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

  // 1. Fingerprint the input ------------------------------------------------

  let inputHash: string;
  try {
    inputHash = hashInput(input);
  } catch (err) {
    console.error("[gateway] input hash failed", { requestId, err });
    reportError(err, { where: "gateway.hash_input", ...ids });
    return internalError(requestId);
  }

  // 2. Replay first -----------------------------------------------------------
  //
  // Nothing else is checked for a key already in use: the recorded outcome
  // is the answer, or the retry is a conflict.

  const { data: previous, error: lookupError } = await admin
    .rpc("find_invocation_by_key", {
      arg_agent_id: actor.agentId,
      arg_idempotency_key: idempotencyKey,
    })
    .maybeSingle<InvocationRow>();

  if (lookupError) {
    console.error("[gateway] find_invocation_by_key failed", {
      requestId,
      lookupError,
    });
    reportError(lookupError, { where: "gateway.find_invocation_by_key", ...ids });
    return internalError(requestId);
  }

  if (previous) {
    // A row without a hash predates the fingerprint and matches any input.
    if (
      previous.service_id !== serviceId ||
      (previous.input_hash !== null &&
        !inputMatchesHash(input, previous.input_hash))
    ) {
      const reuse = BEGIN_ERRORS.idempotency_key_reuse;
      return fail(requestId, reuse.status, reuse.code, reuse.message);
    }
    return await replayResult(previous);
  }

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

  // 5. Begin and hold, or detect a replay ------------------------------------
  //
  // begin_invocation holds the credits in the same transaction. Its hold
  // re-checks funds and limits under a lock, so it can still refuse a call
  // the pre-check passed: a concurrent call took the credits first, or the
  // limits moved. Then no row exists, and a same-key retry starts clean.

  const { data: invocation, error: beginError } = await admin
    .rpc("begin_invocation", {
      arg_agent_id: actor.agentId,
      arg_service_id: serviceId,
      arg_idempotency_key: idempotencyKey,
      arg_request_id: requestId,
      arg_input_hash: inputHash,
    })
    .single<InvocationRow>();

  if (beginError || !invocation) {
    const known = beginError && BEGIN_ERRORS[beginError.message];
    if (known) {
      return fail(requestId, known.status, known.code, known.message);
    }

    if (beginError?.message === "insufficient_funds") {
      // The shortfall rides in DETAIL as a bare integer.
      const shortfall = Number.parseInt(beginError.details ?? "", 10);
      const shortfallCredits = Number.isFinite(shortfall)
        ? shortfall
        : allowed.price_credits;
      return insufficientFunds(
        requestId,
        shortfallCredits,
        createFundingLink({ ownerId: actor.ownerId, shortfallCredits }),
      );
    }
    if (beginError && beginError.message in LIMIT_MESSAGES) {
      return fail(
        requestId,
        403,
        "forbidden",
        LIMIT_MESSAGES[beginError.message],
      );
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

  // Lost the race against a concurrent call with the same key.
  if (invocation.request_id !== requestId) {
    return await replayResult(invocation);
  }

  // 6. Call the provider ----------------------------------------------------

  let result: ProviderResult;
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
    // Signing or query encoding failed: the provider was never called. The
    // call fails as gateway_error, so the hold is released below and the
    // provider's metrics never count it.
    console.error("[gateway] SIGNING FAILED, failing as gateway_error", {
      requestId,
      invocationId: invocation.id,
      err,
    });
    reportError(err, {
      where: "gateway.sign_request",
      ...ids,
      invocationId: invocation.id,
    });
    result = {
      outcome: { status: "failed", reason: "gateway_error" },
      providerStatusCode: null,
      startedAt: null,
      completedAt: null,
    };
  }

  const { outcome, providerStatusCode, startedAt, completedAt } = result;

  // 7. Finish ---------------------------------------------------------------
  //
  // One transaction: settle or release the hold, finish the row, and store a
  // successful output. This response is the output's first read, so it's kept
  // for an hour, for a retry after a lost response. One too large to store is
  // still returned this once.

  const encrypted = outcome.status === "success"
    ? encryptOutput(outcome.payload)
    : null;

  const { data: finished, error: finishError } = await admin
    .rpc("finish_invocation", {
      arg_invocation_id: invocation.id,
      arg_status: outcome.status,
      arg_failure_reason: outcome.status === "failed" ? outcome.reason : null,
      arg_provider_status_code: providerStatusCode,
      arg_provider_started_at: startedAt?.toISOString() ?? null,
      arg_provider_completed_at: completedAt?.toISOString() ?? null,
      arg_output_ciphertext: encrypted?.ciphertext ?? null,
      arg_output_key_version: encrypted?.keyVersion ?? null,
      // Returned in this response, so this is its first read.
      arg_output_delivered: true,
      // Only an answer the provider might have sent after accepting the call
      // can lose to its own `started`: a success, a 2xx with the wrong shape,
      // or no answer in time.
      arg_keep_if_accepted: outcome.status === "success" ||
        outcome.reason === "schema_violation" ||
        outcome.reason === "timeout",
    })
    .single<InvocationRow>();

  if (finishError || !finished) {
    // The agent still gets the true outcome. The row and its hold stay
    // processing until the sweeper fails them, so the consumer's credits are
    // only briefly unavailable.
    console.error("[gateway] FINISH_INVOCATION FAILED, row left for the sweeper", {
      requestId,
      invocationId: invocation.id,
      outcome: outcome.status === "failed" ? outcome.reason : "success",
      finishError,
    });
    reportError(finishError ?? new Error("finish_invocation returned no row"), {
      where: "gateway.finish_invocation",
      ...ids,
      invocationId: invocation.id,
    });
  } else if (finished.status === "processing") {
    // The provider accepted the call before answering: its answer isn't the
    // result, and the call is still running.
    return await replayResult(finished);
  }

  // 8. Respond --------------------------------------------------------------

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
    completedAt: finished?.completed_at ?? new Date().toISOString(),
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
