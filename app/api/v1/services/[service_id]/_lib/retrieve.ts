// app/api/v1/services/_lib/get-service.ts
//
// GET /v1/services/{service_id}
//
// Published services are readable by any credential. A draft or disabled
// service is readable only by its owner, which is what lets a provider check
// something before it goes live.
//
// The owner reads the service as they publish it, with their own price in
// price_cents. Anyone else reads it as discovery shows it, with price_usd,
// the charge including the buyer fee: the price an agent reads here is the
// price it pays.

import { searchServices } from "../../_lib/search";

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { apiError, apiSuccess, newRequestId } from "@/lib/api/response";
import {
  SERVICE_COLUMNS,
  type ServiceRow,
  toOwnerService,
} from "../../_lib/serialise";
import { resolveAgentOrDeveloper } from "@/lib/supabase/gateway-actor";

export async function GET(
  request: Request,
  context: { params: Promise<{ service_id: string }> },
) {
  const requestId = newRequestId();

  // Either credential works, so resolve without asserting a kind.
  const auth = await resolveAgentOrDeveloper(request.headers);
  if (!auth.ok) {
    const code = auth.status === 403
      ? "forbidden"
      : auth.status === 500
      ? "internal_error"
      : "unauthorized";
    return apiError(auth.status, code, auth.message, requestId);
  }

  // params is a promise in Next 15 and later.
  const { service_id: serviceId } = await context.params;

  const { data, error } = await adminClient()
    .from("services")
    .select(SERVICE_COLUMNS)
    .eq("id", serviceId)
    .maybeSingle<ServiceRow>();

  if (error) {
    console.error("[api] service read failed", { requestId, serviceId, error });
    reportError(error, { where: "api.service_read", requestId, serviceId });
    return apiError(
      500,
      "internal_error",
      "Could not read the service.",
      requestId,
    );
  }

  const isOwner = data?.owner_id === auth.actor.ownerId;

  // An unpublished service belonging to someone else is reported as missing
  // rather than forbidden. There is nothing for a stranger to learn about a
  // draft, including that it exists.
  if (!data || (data.status !== "published" && !isOwner)) {
    return apiError(404, "not_found", "No such service.", requestId);
  }

  if (isOwner) return apiSuccess(toOwnerService(data), requestId);

  const listed = await searchServices({
    query: null,
    categories: [],
    maxPriceCredits: null,
    limit: 1,
    cursor: null,
    requestId,
    serviceId,
  });
  if (!listed.ok) {
    return apiError(
      500,
      "internal_error",
      "Could not read the service.",
      requestId,
    );
  }
  const [service] = listed.services;
  if (!service) return apiError(404, "not_found", "No such service.", requestId);

  return apiSuccess(service, requestId);
}
