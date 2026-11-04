// Answering a retry. A call whose Idempotency-Key is already in use gets the
// outcome recorded for it, or a conflict when the retry isn't the same call.

import { decryptOutput } from "@/lib/crypto/output-encryption";
import { inputMatchesHash } from "@/lib/crypto/input-hash";
import { reportError } from "@/lib/error-reporting";
import { adminClient } from "@/lib/supabase/admin";
import { type InvokeContext, reportGatewayError } from "./context";
import {
  BEGIN_ERRORS,
  fail,
  FAILURE_RESPONSES,
  internalError,
  type InvocationRow,
  type InvokeInProgress,
  type InvokeServiceResult,
} from "./errors";
import { progressOf } from "./progress";

/**
 * The answer for a key already in use, or null when the key is new. Nothing
 * else is checked for a key in use: the recorded outcome is the answer, or the
 * retry is a conflict.
 */
export async function replayPreviousCall(
  context: InvokeContext,
  idempotencyKey: string,
  input: unknown,
): Promise<InvokeServiceResult | null> {
  const { data: previous, error } = await context.admin
    .rpc("find_invocation_by_key", {
      arg_agent_id: context.actor.agentId,
      arg_idempotency_key: idempotencyKey,
    })
    .maybeSingle<InvocationRow>();

  if (error) {
    reportGatewayError(
      context,
      "find_invocation_by_key",
      "find_invocation_by_key failed",
      error,
    );
    return internalError(context.requestId);
  }

  if (!previous) return null;

  if (!isSameCall(previous, context.serviceId, input)) {
    const reuse = BEGIN_ERRORS.idempotency_key_reuse;
    return fail(context.requestId, reuse.status, reuse.code, reuse.message);
  }
  return await replayResult(previous);
}

/** A row without a hash predates the fingerprint and matches any input. */
function isSameCall(
  row: InvocationRow,
  serviceId: string,
  input: unknown,
): boolean {
  return row.service_id === serviceId &&
    (row.input_hash === null || inputMatchesHash(input, row.input_hash));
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
    return inProgressResult(row, { replayed: true });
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

/**
 * A running call, as the agent hears it. `replayed` is false only for the
 * request that started the call.
 */
export function inProgressResult(
  row: InvocationRow,
  { replayed }: { replayed: boolean },
): InvokeInProgress {
  return {
    ok: true,
    inProgress: true,
    requestId: row.request_id,
    invocationId: row.id,
    ...(replayed ? { replayed: true as const } : {}),
    progress: progressOf(row),
  };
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
      "output_burnt",
      `This call completed at ${completedAt}. Its output has been deleted: ` +
        `Varis keeps an output for an hour after it's first returned, or ` +
        `24 hours if it's never read. To run the call again, use a new ` +
        `idempotency key. You'll be charged again.`,
      { invocationId: row.id, replayed: true, completedAt },
    );
  }

  return { ...replayed, outputKept: false };
}
