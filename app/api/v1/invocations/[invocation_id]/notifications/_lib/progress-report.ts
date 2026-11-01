// `started` and `running`: the call goes on. A `started` that arrives while
// the gateway still waits for the provider's first answer accepts the call
// (D26); any later one counts as `running`.

import type { InvocationRow } from "@/app/api/v1/invocations/_lib/errors";
import { answer, endedAnswer, internalErrorAnswer } from "./answer";
import { etaToTimestamp, type NotificationBody } from "./body";
import { type NotificationContext, reportNotificationError } from "./context";

type ProgressBody = Extract<NotificationBody, { status: "started" | "running" }>;

export async function recordProgress(
  context: NotificationContext,
  body: ProgressBody,
): Promise<Response> {
  const { invocation, requestId } = context;
  if (invocation.status !== "processing") return endedAnswer(invocation, requestId);

  const { data, error } = await (
    body.status === "started" && !invocation.provider_accepted_at
      ? acceptCall(context, body)
      : recordRunning(context, body)
  ).single<InvocationRow>();

  if (error || !data) {
    reportNotificationError(
      context,
      body.status === "started" ? "accept_invocation" : "record_invocation_progress",
      error ?? new Error("no row returned"),
    );
    return internalErrorAnswer(requestId);
  }

  if (data.status !== "processing") return endedAnswer(data, requestId);
  return answer(200, requestId, true);
}

function acceptCall(context: NotificationContext, body: ProgressBody) {
  return context.admin.rpc("accept_invocation", {
    arg_invocation_id: context.invocation.id,
    arg_estimated_completion_at: etaToTimestamp(body.eta_seconds),
    arg_provider_message: body.message,
  });
}

function recordRunning(context: NotificationContext, body: ProgressBody) {
  return context.admin.rpc("record_invocation_progress", {
    arg_invocation_id: context.invocation.id,
    arg_progress_percent: body.status === "running"
      ? body.progress_percent ?? null
      : null,
    arg_estimated_completion_at: etaToTimestamp(body.eta_seconds),
    arg_provider_message: body.message,
  });
}
