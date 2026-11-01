// Minting the token a provider uses to report on one invocation. It travels
// to the provider in X-Varis-Notification-Token, and only its hash is kept.

import { type InvokeContext, reportGatewayError } from "./context";

/** The raw token, or null when it couldn't be issued (already reported). */
export async function issueNotificationToken(
  context: InvokeContext,
  invocationId: string,
): Promise<string | null> {
  const { data, error } = await context.admin.rpc(
    "issue_invocation_notification_token",
    { arg_invocation_id: invocationId },
  );

  if (error || typeof data !== "string") {
    reportGatewayError(
      context,
      "issue_invocation_notification_token",
      "issue_invocation_notification_token failed",
      error ?? new Error("issue_invocation_notification_token returned no token"),
      { invocationId },
    );
    return null;
  }
  return data;
}
