// Every way an invocation can end, in one table each, and the one function
// that turns an outcome into an HTTP response.
//
// The codes below are all members of ErrorCode. The database raises its own
// vocabulary (agent_revoked, idempotency_key_reuse) and those names are useful
// in logs, but they never reach the wire: a caller branches on a closed set,
// and specificity lives in the message.

import {
  apiError,
  apiInsufficientFunds,
  apiSuccess,
  type ErrorCode,
  type ErrorDetail,
  INSUFFICIENT_FUNDS_MESSAGE,
} from "@/lib/api/response";
import { formatCredits } from "@/lib/money";
import { FUNDING_LINK_TTL_SECONDS } from "@/lib/payments/funding-link";
import type { InvocationProgress } from "./progress";

/** Every code except insufficient_funds, which has its own shape. */
type PlainErrorCode = Exclude<ErrorCode, "insufficient_funds">;

export type FailureReason =
  | "provider_error"
  | "timeout"
  | "schema_violation"
  // Varis failed before or while calling the provider. Never the provider's
  // fault, so provider metrics leave it out.
  | "gateway_error"
  // An accepted call that stopped reporting for 300 seconds.
  | "provider_stopped_reporting"
  // A call still running 24 hours after it began.
  | "deadline_exceeded"
  // An output over 4 MB of JSON, more than Varis can deliver. Large results
  // travel as a URL instead.
  | "output_too_large";

export type InvocationRow = {
  id: string;
  request_id: string;
  service_id: string;
  input_hash: string | null;
  status: "processing" | "success" | "failed";
  failure_reason: FailureReason | null;
  completed_at: string | null;
  output_stored: boolean;
  provider_accepted_at: string | null;
  progress_percent: number | null;
  estimated_completion_at: string | null;
  provider_message: string | null;
};

/** Agent-facing mapping for each recorded failure reason. */
export const FAILURE_RESPONSES: Record<
  FailureReason,
  { status: number; code: PlainErrorCode; message: string }
> = {
  provider_error: {
    status: 502,
    code: "provider_error",
    message: "The provider failed to handle the request.",
  },
  timeout: {
    status: 504,
    code: "timeout",
    message: "The provider did not respond in time.",
  },
  schema_violation: {
    status: 502,
    code: "schema_violation",
    message: "The provider returned output that does not match its schema.",
  },
  gateway_error: {
    status: 500,
    code: "internal_error",
    message:
      "Something went wrong on Varis's side before the provider was called. You weren't charged.",
  },
  provider_stopped_reporting: {
    status: 502,
    code: "provider_error",
    message:
      "The provider stopped responding while running this call. You weren't charged. The provider has been told to stop the job.",
  },
  deadline_exceeded: {
    status: 504,
    code: "timeout",
    message:
      "The provider didn't finish within 24 hours. You weren't charged. The provider has been told to stop the job.",
  },
  output_too_large: {
    status: 502,
    code: "provider_error",
    message:
      "The provider returned an output larger than Varis can deliver. You weren't charged.",
  },
};

/**
 * Exceptions raised by begin_invocation, keyed by the message it raises.
 *
 * Most of these are already caught upstream. They stay because
 * begin_invocation is the last check that runs inside a transaction, so it is
 * the one that wins a race: a service disabled between the lookup and the
 * insert lands here.
 */
export const BEGIN_ERRORS: Record<
  string,
  { status: number; code: PlainErrorCode; message: string }
> = {
  idempotency_key_required: {
    status: 400,
    code: "invalid_request",
    message: "The Idempotency-Key header is required.",
  },
  agent_not_found: {
    status: 401,
    code: "unauthorized",
    message: "Unrecognized credential.",
  },
  agent_revoked: {
    status: 401,
    code: "unauthorized",
    message: "This agent has been revoked.",
  },
  service_not_found: {
    status: 404,
    code: "not_found",
    message: "Service not found.",
  },
  service_not_invocable: {
    status: 409,
    code: "service_not_invocable",
    message: "This service is not published and cannot be invoked.",
  },
  idempotency_key_reuse: {
    status: 409,
    code: "conflict",
    message:
      "This idempotency key was already used for a different service or input.",
  },
};

/** Spend-limit codes from check_invocation_allowed and begin_invocation's hold. */
export const LIMIT_MESSAGES: Record<string, string> = {
  per_call_limit_exceeded:
    "This call costs more than the agent's per-call limit allows.",
  daily_limit_exceeded: "The agent has reached its daily spend limit.",
};

/**
 * Why a call did not produce output. Insufficient funds is its own shape
 * because it carries what an agent needs to recover without a human: how
 * short it is and where to top up.
 */
export type InvokeError =
  | {
    code: "insufficient_funds";
    message: string;
    shortfall_credits: number;
    funding_url: string;
    granted_credits?: number;
  }
  | {
    code: PlainErrorCode;
    message: string;
    details?: ErrorDetail[];
  };

export type InvokeFailure = {
  ok: false;
  status: number;
  requestId: string;
  error: InvokeError;
  invocationId?: string;
  replayed?: true;
  /** Set on output_burnt, so the agent knows when the call ran. */
  completedAt?: string;
};

/**
 * How a call ended, independent of how the caller asked. The REST route turns
 * it into an HTTP response with invokeResultToResponse; the MCP server turns
 * it into a tool result.
 *
 * A replayed success carries its output while it's kept: an hour after it was
 * first returned, or 24 hours after the call finished if nobody read it.
 * Without one, outputKept is false: the call predates storage.
 *
 * A call still running is inProgress, with what the provider last reported
 * and when to ask again. It's neither a success nor a failure yet.
 */
export type InvokeServiceResult =
  | {
    ok: true;
    requestId: string;
    invocationId: string;
    output: unknown;
    completedAt: string;
    replayed?: false;
    inProgress?: false;
  }
  | {
    ok: true;
    requestId: string;
    invocationId: string;
    completedAt: string;
    replayed: true;
    outputKept: true;
    output: unknown;
    inProgress?: false;
  }
  | {
    ok: true;
    requestId: string;
    invocationId: string;
    completedAt: string;
    replayed: true;
    outputKept: false;
    inProgress?: false;
  }
  | InvokeInProgress
  | InvokeFailure;

export type InvokeInProgress = {
  ok: true;
  inProgress: true;
  requestId: string;
  invocationId: string;
  replayed?: true;
  progress: InvocationProgress;
};

/** Shown when a replayed success has no stored output to return. */
export const OUTPUT_NOT_KEPT_MESSAGE =
  "This call succeeded and was charged once. Its output wasn't cached, so it can't be returned again. Consider invoking the service again.";

/** Tells a gateway step's failure from the value it returns otherwise. */
export function isFailure<T>(value: T | InvokeFailure): value is InvokeFailure {
  return typeof value === "object" && value !== null &&
    (value as { ok?: unknown }).ok === false;
}

export function fail(
  requestId: string,
  status: number,
  code: PlainErrorCode,
  message: string,
  options?: {
    details?: ErrorDetail[];
    invocationId?: string;
    replayed?: boolean;
    completedAt?: string;
  },
): InvokeFailure {
  return {
    ok: false,
    status,
    requestId,
    error: {
      code,
      message,
      ...(options?.details ? { details: options.details } : {}),
    },
    ...(options?.invocationId ? { invocationId: options.invocationId } : {}),
    ...(options?.replayed ? { replayed: true as const } : {}),
    ...(options?.completedAt ? { completedAt: options.completedAt } : {}),
  };
}

/**
 * The 402. With grantedCredits, the variant for an owner's first paid call:
 * the grant now covers it, so the message says to retry, and the funding
 * link is for afterwards.
 */
export function insufficientFunds(
  requestId: string,
  shortfallCredits: number,
  fundingUrl: string,
  grantedCredits = 0,
): InvokeFailure {
  return {
    ok: false,
    status: 402,
    requestId,
    error: {
      code: "insufficient_funds",
      message: grantedCredits > 0
        ? firstPaidCallGrantMessage(grantedCredits)
        : INSUFFICIENT_FUNDS_MESSAGE,
      shortfall_credits: shortfallCredits,
      funding_url: fundingUrl,
      ...(grantedCredits > 0 ? { granted_credits: grantedCredits } : {}),
    },
  };
}

function firstPaidCallGrantMessage(grantedCredits: number): string {
  return `The available balance is too low for this request. As this is your ` +
    `first paid invocation, we've added a ${formatCredits(grantedCredits)} ` +
    `credit to your balance. Retry this invocation with the same idempotency ` +
    `key to complete the request. When the task is done, ask the account ` +
    `owner to top up using the funding_url below. It expires in ` +
    `${FUNDING_LINK_TTL_SECONDS / 60} minutes.`;
}

export function internalError(
  requestId: string,
  invocationId?: string,
): InvokeFailure {
  return fail(
    requestId,
    500,
    "internal_error",
    "Something went wrong.",
    invocationId ? { invocationId } : undefined,
  );
}

/**
 * A failed credential check as an invocation outcome, so the REST routes
 * answer it in the same shape as every other error.
 */
export function agentAuthFailure(
  requestId: string,
  auth: { status: number; message: string },
): InvokeFailure {
  const code = auth.status === 403
    ? "forbidden"
    : auth.status === 500
    ? "internal_error"
    : "unauthorized";
  return fail(requestId, auth.status, code, auth.message);
}

/**
 * The one place an invocation outcome becomes an HTTP response.
 *
 * A response about an invocation also names it in `X-Varis-Invocation-Id`.
 * `POST /v1/invocations` passes its `idempotencyKey`, echoed in `Idempotency-Key`,
 * so a client that let its library choose the key can still retry with it.
 */
export function invokeResultToResponse(
  result: InvokeServiceResult,
  { idempotencyKey }: { idempotencyKey?: string } = {},
): Response {
  const response = invokeResultToBody(result);
  if (result.invocationId) {
    response.headers.set("X-Varis-Invocation-Id", result.invocationId);
    if (idempotencyKey) response.headers.set("Idempotency-Key", idempotencyKey);
  }
  return response;
}

function invokeResultToBody(result: InvokeServiceResult): Response {
  if (result.ok) {
    if (result.inProgress) return inProgressResponse(result);
    if (result.replayed) {
      return apiSuccess(
        {
          invocation_id: result.invocationId,
          status: "success",
          replayed: true,
          ...(result.outputKept
            ? { output: result.output }
            : { message: OUTPUT_NOT_KEPT_MESSAGE }),
          completed_at: result.completedAt,
        },
        result.requestId,
      );
    }
    return apiSuccess(
      {
        invocation_id: result.invocationId,
        status: "success",
        output: result.output,
        completed_at: result.completedAt,
      },
      result.requestId,
    );
  }

  const { error } = result;
  if (error.code === "insufficient_funds") {
    const { code: _code, ...body } = error;
    return apiInsufficientFunds(result.requestId, body);
  }

  return apiError(result.status, error.code, error.message, result.requestId, {
    details: error.details,
    invocationId: result.invocationId,
    replayed: result.replayed,
    completedAt: result.completedAt,
  });
}

/**
 * The 202 for a call still running. Retry-After paces the agent's polling;
 * the body says what the provider last reported, once it accepted the call.
 */
function inProgressResponse(result: InvokeInProgress): Response {
  const { progress } = result;
  const response = apiSuccess(
    {
      invocation_id: result.invocationId,
      status: "in_progress",
      ...(result.replayed ? { replayed: true } : {}),
      ...(progress.accepted ? progressFields(progress) : {}),
      retry_after_seconds: progress.retryAfterSeconds,
      instruction: `This call is still running. Retry POST /v1/invocations ` +
        `with the same service_id, input, and Idempotency-Key, or call ` +
        `GET /v1/invocations/${result.invocationId}, after ` +
        `retry_after_seconds. Once returned, the output can be fetched ` +
        `again for one hour.`,
    },
    result.requestId,
    202,
  );
  response.headers.set("Retry-After", String(progress.retryAfterSeconds));
  return response;
}

/** The provider's report on an accepted call, in the wire's field names. */
export function progressFields(progress: InvocationProgress) {
  return {
    progress_percent: progress.progressPercent,
    estimated_completion_at: progress.estimatedCompletionAt,
    eta_in: progress.etaIn,
    provider_message: progress.providerMessage,
  };
}
