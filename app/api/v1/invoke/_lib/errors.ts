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
import { decryptOutput } from "@/lib/crypto/output-encryption";
import { reportError } from "@/lib/error-reporting";
import { adminClient } from "@/lib/supabase/admin";
import { FUNDING_LINK_TTL_SECONDS } from "@/lib/payments/funding-link";

/** Every code except insufficient_funds, which has its own shape. */
type PlainErrorCode = Exclude<ErrorCode, "insufficient_funds">;

export type FailureReason =
  | "provider_error"
  | "timeout"
  | "schema_violation"
  // Varis failed before or while calling the provider. Never the provider's
  // fault, so provider metrics leave it out.
  | "gateway_error";

export type InvocationRow = {
  id: string;
  request_id: string;
  service_id: string;
  input_hash: string | null;
  status: "processing" | "success" | "failed";
  failure_reason: FailureReason | null;
  completed_at: string | null;
  output_stored: boolean;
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
  /** Set on output_expired, so the agent knows when the call ran. */
  completedAt?: string;
};

/**
 * How a call ended, independent of how the caller asked. The REST route turns
 * it into an HTTP response with invokeResultToResponse; the MCP server turns
 * it into a tool result.
 *
 * A replayed success carries its output while it's kept: an hour after it was
 * first returned, or 24 hours after the call finished if nobody read it.
 * Without one, outputKept is false: the output was too large to store, or the
 * call predates storage.
 */
export type InvokeServiceResult =
  | {
    ok: true;
    requestId: string;
    invocationId: string;
    output: unknown;
    completedAt: string;
    replayed?: false;
  }
  | {
    ok: true;
    requestId: string;
    invocationId: string;
    completedAt: string;
    replayed: true;
    outputKept: true;
    output: unknown;
  }
  | {
    ok: true;
    requestId: string;
    invocationId: string;
    completedAt: string;
    replayed: true;
    outputKept: false;
  }
  | InvokeFailure;

/** Shown when a replayed success has no stored output to return. */
export const OUTPUT_NOT_KEPT_MESSAGE =
  "This call succeeded and was charged once. Its output wasn't cached, so it can't be returned again. Consider invoking the service again.";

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
 * The outcome recorded on the row a previous call with this Idempotency-Key
 * created. The request_id returned is the ORIGINAL one, which is how a caller
 * tells a replay from a fresh call.
 *
 * A success returns its stored output while it's kept, and each read counts
 * toward its hour. Once a stored output is gone, a 410 says when the call ran,
 * so the agent can decide whether to pay to run it again.
 */
export async function replayResult(
  row: InvocationRow,
): Promise<InvokeServiceResult> {
  if (row.status === "processing") {
    return fail(
      row.request_id,
      409,
      "invocation_in_progress",
      "A call with this Idempotency-Key is still in progress.",
      { invocationId: row.id, replayed: true },
    );
  }

  if (row.status === "failed" && row.failure_reason) {
    const failure = FAILURE_RESPONSES[row.failure_reason];
    return fail(row.request_id, failure.status, failure.code, failure.message, {
      invocationId: row.id,
      replayed: true,
    });
  }

  return await replaySuccess(row);
}

async function replaySuccess(row: InvocationRow): Promise<InvokeServiceResult> {
  const completedAt = row.completed_at ?? new Date().toISOString();
  const replayed = {
    ok: true as const,
    requestId: row.request_id,
    invocationId: row.id,
    completedAt,
    replayed: true as const,
  };

  const { data, error } = await adminClient()
    .rpc("read_invocation_output", { arg_invocation_id: row.id })
    .maybeSingle<{ ciphertext: string; key_version: number }>();

  if (error) {
    console.error("[gateway] read_invocation_output failed", {
      invocationId: row.id,
      error,
    });
    reportError(error, {
      where: "gateway.read_invocation_output",
      invocationId: row.id,
    });
    return internalError(row.request_id, row.id);
  }

  if (data) {
    try {
      const output = decryptOutput(data.ciphertext, data.key_version);
      return { ...replayed, outputKept: true, output };
    } catch (err) {
      // A rotated secret or a corrupted row. Retrying won't help, so the
      // agent hears the output is gone, and Varis hears why.
      console.error("[gateway] stored output did not decrypt", {
        invocationId: row.id,
        err,
      });
      reportError(err, {
        where: "gateway.decrypt_output",
        invocationId: row.id,
      });
      return { ...replayed, outputKept: false };
    }
  }

  // Stored, and now gone: read more than an hour ago, or never read in 24.
  if (row.output_stored) {
    return fail(
      row.request_id,
      410,
      "output_expired",
      `This call completed at ${completedAt}. Its output has been deleted: ` +
        `Varis keeps an output for an hour after it's first returned, or ` +
        `24 hours if it's never read. To run the call again, use a new ` +
        `idempotency key. You'll be charged again.`,
      { invocationId: row.id, replayed: true, completedAt },
    );
  }

  return { ...replayed, outputKept: false };
}

/** The one place an invocation outcome becomes an HTTP response. */
export function invokeResultToResponse(result: InvokeServiceResult): Response {
  if (result.ok) {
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
