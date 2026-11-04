// What every gateway step needs to know about the call it serves, and the one
// way a step reports an unexpected failure.

import { reportError } from "@/lib/error-reporting";
import type { adminClient } from "@/lib/supabase/admin";
import type { AgentActor } from "@/lib/supabase/gateway-actor";

export type InvokeContext = {
  admin: ReturnType<typeof adminClient>;
  actor: AgentActor;
  serviceId: string;
  requestId: string;
  // Tags for reportError. Expected outcomes (a 4xx, a provider failure) are
  // never reported: they land in invocations already.
  ids: {
    ownerId: string;
    agentId: string;
    serviceId: string;
    requestId: string;
  };
};

export function invokeContext(
  admin: InvokeContext["admin"],
  actor: AgentActor,
  serviceId: string,
  requestId: string,
): InvokeContext {
  return {
    admin,
    actor,
    serviceId,
    requestId,
    ids: {
      ownerId: actor.ownerId,
      agentId: actor.agentId,
      serviceId,
      requestId,
    },
  };
}

/**
 * Logs and reports a failure Varis caused. `where` names the step, as
 * `gateway.<where>`. `invocationId` tags the report once a row exists;
 * `details` go to the log only.
 */
export function reportGatewayError(
  context: InvokeContext,
  where: string,
  logMessage: string,
  err: unknown,
  { invocationId, details }: {
    invocationId?: string;
    details?: Record<string, unknown>;
  } = {},
): void {
  console.error(`[gateway] ${logMessage}`, {
    requestId: context.requestId,
    ...(invocationId ? { invocationId } : {}),
    ...details,
    err,
  });
  reportError(err, {
    where: `gateway.${where}`,
    ...context.ids,
    ...(invocationId ? { invocationId } : {}),
  });
}
