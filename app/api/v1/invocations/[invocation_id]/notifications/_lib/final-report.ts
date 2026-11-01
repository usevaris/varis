// `completed` and `failed`: the provider's word on how the call ended. Both
// end it through finish_invocation, which settles or refunds in the same
// transaction and ignores a report on a call already over.
//
// A completed result is checked against the service's output schema, as a
// sync answer is, and must be at most 4 MB of JSON. Its output is stored for
// 24 hours, waiting for its first read.

import {
  describeErrors,
  type ServiceValidators,
  validatorsFor,
} from "@/lib/gateway/validators";
import {
  encryptOutput,
  isOutputTooLarge,
} from "@/lib/crypto/output-encryption";
import type {
  FailureReason,
  InvocationRow,
} from "@/app/api/v1/invocations/_lib/errors";
import { answer, endedAnswer, internalErrorAnswer } from "./answer";
import type { NotificationBody } from "./body";
import { type NotificationContext, reportNotificationError } from "./context";

type Completed = Extract<NotificationBody, { status: "completed" }>;
type Failed = Extract<NotificationBody, { status: "failed" }>;

export async function recordCompletion(
  context: NotificationContext,
  { result }: Completed,
): Promise<Response> {
  const { invocation, requestId } = context;
  if (invocation.status !== "processing") return endedAnswer(invocation, requestId);

  if (isOutputTooLarge(JSON.stringify(result))) {
    console.warn("[notifications] completed result is too large", {
      requestId,
      invocationId: invocation.id,
    });
    return await endWith(context, { status: "failed", reason: "output_too_large" });
  }

  const validateOutput = await loadOutputValidator(context);
  if (validateOutput === "unavailable") return internalErrorAnswer(requestId);
  if (validateOutput === "invalid") {
    return await endWith(context, { status: "failed", reason: "provider_error" });
  }

  if (!validateOutput(result)) {
    console.warn("[notifications] completed result violates schema", {
      requestId,
      invocationId: invocation.id,
      errors: validateOutput.errors,
    });
    return await endWith(context, {
      status: "failed",
      reason: "schema_violation",
      details: describeErrors(validateOutput.errors),
    });
  }

  return await endWith(context, { status: "success", output: result });
}

export async function recordFailure(
  context: NotificationContext,
  { message }: Failed,
): Promise<Response> {
  const { invocation, requestId } = context;
  if (invocation.status !== "processing") return endedAnswer(invocation, requestId);

  console.warn("[notifications] provider reported failure", {
    requestId,
    invocationId: invocation.id,
    message,
  });
  return await endWith(context, { status: "failed", reason: "provider_error" });
}

type Ending =
  | { status: "success"; output: unknown }
  | { status: "failed"; reason: FailureReason; details?: ReturnType<typeof describeErrors> };

/**
 * Ends the call and answers the provider. When finish_invocation hands back
 * a row this report didn't end (another report or the sweeper got there
 * first), the answer describes that row instead.
 */
async function endWith(
  context: NotificationContext,
  ending: Ending,
): Promise<Response> {
  const { requestId } = context;
  const encrypted = ending.status === "success" ? encryptOutput(ending.output) : null;

  const { data, error } = await context.admin
    .rpc("finish_invocation", {
      arg_invocation_id: context.invocation.id,
      arg_status: ending.status,
      arg_failure_reason: ending.status === "failed" ? ending.reason : null,
      arg_provider_status_code: null,
      arg_provider_started_at: null,
      arg_provider_completed_at: new Date().toISOString(),
      arg_output_ciphertext: encrypted?.ciphertext ?? null,
      arg_output_key_version: encrypted?.keyVersion ?? null,
      // Nobody has read it yet: the agent collects it by polling.
      arg_output_delivered: false,
      arg_keep_if_accepted: false,
    })
    .single<InvocationRow>();

  if (error || !data) {
    reportNotificationError(
      context,
      "finish_invocation",
      error ?? new Error("finish_invocation returned no row"),
    );
    return internalErrorAnswer(requestId);
  }

  const endedHere = ending.status === data.status &&
    (ending.status === "success" || ending.reason === data.failure_reason);
  if (!endedHere) return endedAnswer(data, requestId);

  if (ending.status === "failed" && ending.reason === "schema_violation") {
    return answer(422, requestId, false, {
      code: "schema_violation",
      message: "result does not match the service's output schema.",
      details: ending.details,
    });
  }
  if (ending.status === "failed" && ending.reason === "output_too_large") {
    return answer(413, requestId, false, {
      code: "provider_error",
      message: "result is larger than 4 MB of JSON. Return a large result " +
        "as a URL to your own storage instead.",
      failure_reason: "output_too_large",
    });
  }
  return answer(200, requestId, false);
}

/**
 * The service's output validator. "unavailable" when Varis couldn't read the
 * service, so the SDK retries; "invalid" when its schema doesn't compile,
 * which is the provider's to fix (and a hole in publish's check, so it's
 * reported).
 */
async function loadOutputValidator(
  context: NotificationContext,
): Promise<ServiceValidators["output"] | "unavailable" | "invalid"> {
  const { data: service, error } = await context.admin
    .from("services")
    .select("id, input_schema, output_schema, content_hash")
    .eq("id", context.invocation.service_id)
    .maybeSingle<{
      id: string;
      input_schema: unknown;
      output_schema: unknown;
      content_hash: string | null;
    }>();

  if (error || !service) {
    reportNotificationError(
      context,
      "service_lookup",
      error ?? new Error("service not found"),
    );
    return "unavailable";
  }

  try {
    return validatorsFor(service).output;
  } catch (err) {
    reportNotificationError(context, "schema_compile", err);
    return "invalid";
  }
}
