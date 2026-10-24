// app/api/v1/services/_lib/update-service.ts
//
// PATCH /v1/services/{service_id}
//
// Partial update. Only the fields present in the body are validated and sent,
// and update_service treats a null argument as "not supplied". slug is
// immutable: republishing under a new slug creates a second service, which is
// the behaviour a CLI diffing against a codebase needs.

import { adminClient } from "@/lib/supabase/admin";
import { centsToCredits } from "@/lib/money";
import { reportError } from "@/lib/error-reporting";
import { apiError, apiSuccess, newRequestId } from "@/lib/api/response";
import {
  checkCategories,
  checkDescription,
  checkInstructions,
  checkEndpointUrl,
  checkGetInput,
  checkMethod,
  checkName,
  checkPriceCents,
  checkSchema,
  checkServiceType,
  checkStatus,
  checkVersion,
  FieldErrors,
} from "../../_lib/fields";
import {
  SERVICE_COLUMNS,
  type ServiceRow,
  toOwnerService,
} from "../../_lib/serialise";
import {
  PERMISSIONS,
  requireDeveloperWithMembership,
} from "@/lib/supabase/gateway-actor";

/** Mirrors ServiceUpdate in openapi.yaml. Every field optional. */
type UpdateBody = Record<string, unknown>;

const UPDATABLE = [
  "name",
  "description",
  "instructions",
  "service_type",
  "categories",
  "input_schema",
  "output_schema",
  "endpoint_url",
  "price_cents",
  "version",
  "status",
  "method",
] as const;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ service_id: string }> },
) {
  const requestId = newRequestId();

  const auth = await requireDeveloperWithMembership(request.headers, [
    PERMISSIONS.servicesWrite,
  ]);
  if (!auth.ok) {
    const code = auth.status === 403
      ? "forbidden"
      : auth.status === 500
      ? "internal_error"
      : "unauthorized";
    return apiError(auth.status, code, auth.message, requestId);
  }

  const { service_id: serviceId } = await context.params;

  let body: UpdateBody;
  try {
    body = await request.json();
  } catch {
    return apiError(
      400,
      "invalid_request",
      "The body is not valid JSON.",
      requestId,
    );
  }

  // `in` rather than a truthiness check: an explicit null is a caller error
  // worth reporting, not a field to silently skip.
  const present = UPDATABLE.filter((field) => field in body);

  if (present.length === 0) {
    return apiError(
      400,
      "invalid_request",
      "Send at least one field to update.",
      requestId,
    );
  }

  if ("slug" in body) {
    return apiError(
      400,
      "invalid_request",
      "slug is immutable. Publish under a new slug to create a second service.",
      requestId,
    );
  }

  const errors = new FieldErrors();

  // Only what was sent gets validated. That is the whole difference between
  // this and publish, and why the checks live in service-fields.ts.
  if ("name" in body) checkName(body.name, errors);
  if ("description" in body) checkDescription(body.description, errors);
  if ("instructions" in body) checkInstructions(body.instructions, errors);
  if ("service_type" in body) checkServiceType(body.service_type, errors);
  if ("categories" in body) checkCategories(body.categories, errors);
  if ("input_schema" in body) {
    checkSchema(body.input_schema, "input_schema", errors);
  }
  if ("output_schema" in body) {
    checkSchema(body.output_schema, "output_schema", errors);
  }
  if ("endpoint_url" in body) checkEndpointUrl(body.endpoint_url, errors);
  if ("price_cents" in body) checkPriceCents(body.price_cents, errors);
  if ("version" in body) checkVersion(body.version, errors);
  if ("status" in body) checkStatus(body.status, errors);
  if ("method" in body) checkMethod(body.method, errors);

  // Flatness depends on the MERGED service: a PATCH that sends only
  // method: "GET" must still reject a nested input schema already stored, and
  // one that sends only input_schema must be checked against the stored
  // method. Read the stored half when the body lacks it. A missing row is left
  // to update_service, which answers 404 or 403.
  if (errors.ok && ("method" in body || "input_schema" in body)) {
    let method = body.method;
    let inputSchema = body.input_schema;

    if (!("method" in body) || !("input_schema" in body)) {
      const { data: stored } = await adminClient()
        .from("services")
        .select("method, input_schema")
        .eq("id", serviceId)
        .maybeSingle<{ method: string; input_schema: unknown }>();
      if (stored) {
        method ??= stored.method;
        inputSchema ??= stored.input_schema;
      }
    }

    if (method === "GET" && inputSchema !== undefined) {
      checkGetInput(inputSchema, errors);
    }
  }

  if (!errors.ok) {
    return apiError(
      400,
      "invalid_request",
      "The update is invalid.",
      requestId,
      { details: errors.items },
    );
  }

  // null for anything absent. update_service reads null as "leave it alone".
  const arg = <T>(field: string): T | null =>
    field in body ? (body[field] as T) : null;

  const { data, error } = await adminClient().rpc("update_service", {
    arg_owner_id: auth.actor.ownerId,
    arg_service_id: serviceId,
    arg_name: arg<string>("name"),
    arg_description: arg<string>("description"),
    arg_service_type: arg<string>("service_type"),
    arg_category_slugs: arg<string[]>("categories"),
    arg_input_schema: arg<Record<string, unknown>>("input_schema"),
    arg_output_schema: arg<Record<string, unknown>>("output_schema"),
    arg_endpoint_url: arg<string>("endpoint_url"),
    arg_price_credits: "price_cents" in body
      ? centsToCredits(body.price_cents as number)
      : null,
    arg_version: arg<string>("version"),
    arg_status: arg<string>("status"),
    arg_method: arg<string>("method"),
    // null to update_service means "leave alone", so a JSON null, which
    // removes them, goes as the empty string.
    arg_instructions: "instructions" in body
      ? (body.instructions as string | null) ?? ""
      : null,
  });

  if (error) {
    // The function raises distinct codes so a missing service and someone
    // else's service get different answers.
    if (
      error.message?.includes("service_not_found") || error.code === "P0002"
    ) {
      return apiError(404, "not_found", "No such service.", requestId);
    }
    if (
      error.message?.includes("service_not_owned") || error.code === "42501"
    ) {
      return apiError(
        403,
        "forbidden",
        "This service belongs to another owner.",
        requestId,
      );
    }
    // Both are the caller's fault, so both are 400. 22023 is the function's
    // own raise, written for developers, so its message is passed on. 23503 is
    // a foreign key violation, which here means an unknown category slug;
    // Postgres's message names tables and constraints, so it is replaced.
    if (error.code === "22023") {
      return apiError(400, "invalid_request", error.message, requestId);
    }
    if (error.code === "23503") {
      return apiError(
        400,
        "invalid_request",
        "categories contains a slug that isn't a Varis category.",
        requestId,
        { details: [{ path: "/categories", message: "contains an unknown category" }] },
      );
    }

    console.error("[api] update_service failed", {
      requestId,
      serviceId,
      error,
    });
    reportError(error, {
      where: "api.update_service",
      requestId,
      serviceId,
      ownerId: auth.actor.ownerId,
    });
    return apiError(
      500,
      "internal_error",
      "Could not update the service.",
      requestId,
    );
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.service_id) {
    console.error("[api] update_service returned no row", { requestId, data });
    reportError(new Error("update_service returned no row"), {
      where: "api.update_service",
      requestId,
      serviceId,
    });
    return apiError(
      500,
      "internal_error",
      "Could not update the service.",
      requestId,
    );
  }

  const { data: updated, error: readError } = await adminClient()
    .from("services")
    .select(SERVICE_COLUMNS)
    .eq("id", serviceId)
    .maybeSingle<ServiceRow>();

  if (readError || !updated) {
    console.error("[api] updated service not readable", {
      requestId,
      serviceId,
      readError,
    });
    reportError(readError ?? new Error("updated service not readable"), {
      where: "api.update_service_read",
      requestId,
      serviceId,
    });
    return apiError(
      500,
      "internal_error",
      "The service was updated but could not be read back.",
      requestId,
    );
  }

  return apiSuccess(
    { ...toOwnerService(updated), unchanged: row.unchanged === true },
    requestId,
  );
}
