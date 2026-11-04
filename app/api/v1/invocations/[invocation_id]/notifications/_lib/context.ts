// What every step of a notification needs, and the one way a step reports a
// failure Varis caused. The result and the token never reach a log.

import { reportError } from "@/lib/error-reporting";
import type { adminClient } from "@/lib/supabase/admin";
import type { InvocationRow } from "@/app/api/v1/invocations/_lib/errors";

export type NotificationContext = {
  admin: ReturnType<typeof adminClient>;
  requestId: string;
  /** The invocation the token authenticated, as it was then. */
  invocation: InvocationRow;
};

export function reportNotificationError(
  context: NotificationContext,
  where: string,
  err: unknown,
): void {
  console.error(`[notifications] ${where} failed`, {
    requestId: context.requestId,
    invocationId: context.invocation.id,
    err,
  });
  reportError(err, {
    where: `notifications.${where}`,
    requestId: context.requestId,
    invocationId: context.invocation.id,
  });
}
