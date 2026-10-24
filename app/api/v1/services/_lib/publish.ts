// app/api/v1/services/_lib/publish-service.ts
//
// POST /v1/services
//
// Upserts on (owner_id, slug). This route assumes the SDK and CLI already
// caught duplicate slugs within a publish run, so the server does not ask:
// publish_service is idempotent by design and returns created, updated, or
// unchanged.
//
// Field rules live in ./fields, shared with the PATCH handler. The only
// difference between the two operations is which fields are required, so the
// checks themselves belong in one place.

import { adminClient } from "@/lib/supabase/admin";
import { centsToCredits } from "@/lib/money";
import { reportError } from "@/lib/error-reporting";
import { apiError, apiSuccess, newRequestId } from "@/lib/api/response";
import {
  checkCategories,
  checkDescription,
  checkEndpointUrl,
  checkGetInput,
  checkInstructions,
  checkMethod,
  checkName,
  checkPriceCents,
  checkSchema,
  checkServiceType,
  checkSlug,
  checkStatus,
  checkVersion,
  FieldErrors,
} from "./fields";
import { SERVICE_COLUMNS, type ServiceRow, toOwnerService } from "./serialise";
import { DEFAULT_SERVICE_METHOD } from "@/lib/schema/flat-input";
import {
  PERMISSIONS,
  requireDeveloperWithMembership,
} from "@/lib/supabase/gateway-actor";

/** Mirrors ServiceInput in openapi.yaml. */
type PublishBody = Record<string, unknown>;

const DEFAULT_VERSION = "1.0.0";
const DEFAULT_STATUS = "published";
/** Free. Mirrors the SDK generator's default and services.price_credits. */
const DEFAULT_PRICE_CENTS = 0;

export async function POST(request: Request) {
  const requestId = newRequestId();

  const auth = await requireDeveloperWithMembership(request.headers, [
    PERMISSIONS.servicesWrite,
  ]);
  if (!auth.ok) {
    // The resolver's codes are narrower than the wire enum, so collapse them.
    const code = auth.status === 403
      ? "forbidden"
      : auth.status === 500
      ? "internal_error"
      : "unauthorized";
    return apiError(auth.status, code, auth.message, requestId);
  }

  let body: PublishBody;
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

  const errors = new FieldErrors();

  // Required on publish. Each check runs unconditionally, so a missing field
  // and a malformed one both report against the same path.
  checkSlug(body.slug, errors);
  checkName(body.name, errors);
  checkDescription(body.description, errors);
  checkServiceType(body.service_type, errors);
  checkCategories(body.categories, errors);
  checkSchema(body.input_schema, "input_schema", errors);
  checkSchema(body.output_schema, "output_schema", errors);
  checkEndpointUrl(body.endpoint_url, errors);

  // Optional, with server-side defaults. Validated only when supplied, which
  // is the same rule the PATCH handler applies to every field.
  const version = "version" in body ? body.version : DEFAULT_VERSION;
  if ("version" in body) checkVersion(body.version, errors);

  const status = "status" in body ? body.status : DEFAULT_STATUS;
  if ("status" in body) checkStatus(body.status, errors);

  const priceCents = "price_cents" in body
    ? body.price_cents
    : DEFAULT_PRICE_CENTS;
  if ("price_cents" in body) checkPriceCents(body.price_cents, errors);

  // Declarative too: omitted, null, or blank removes stored instructions.
  if ("instructions" in body) checkInstructions(body.instructions, errors);
  const instructions = typeof body.instructions === "string"
    ? body.instructions.trim() || null
    : null;

  // Publishing is declarative: the body is the whole definition, so an omitted
  // method means the default, even when the stored service is POST.
  const method = "method" in body ? body.method : DEFAULT_SERVICE_METHOD;
  if ("method" in body) checkMethod(body.method, errors);

  // Only once the schema itself is valid, so a malformed one reports once.
  const inputSchemaValid = !errors.items.some((e) =>
    e.path.startsWith("/input_schema")
  );
  if (method === "GET" && inputSchemaValid) {
    checkGetInput(body.input_schema, errors);
  }

  if (!errors.ok) {
    return apiError(
      400,
      "invalid_request",
      "The service definition is invalid.",
      requestId,
      { details: errors.items },
    );
  }

  // auth.actor.userId is the human who ran `varis publish`, derived from the
  // credential and never from the body. publish_service stores it as
  // created_by_user_id and checks that it is a member of the owner.
  const { data, error } = await adminClient().rpc("publish_service", {
    arg_owner_id: auth.actor.ownerId,
    arg_created_by_user_id: auth.actor.userId,
    arg_slug: body.slug as string,
    arg_name: (body.name as string).trim(),
    arg_description: (body.description as string).trim(),
    arg_service_type: body.service_type as string,
    arg_category_slugs: body.categories as string[],
    arg_input_schema: body.input_schema as Record<string, unknown>,
    arg_output_schema: body.output_schema as Record<string, unknown>,
    arg_endpoint_url: body.endpoint_url as string,
    arg_price_credits: centsToCredits(priceCents as number),
    arg_version: version as string,
    arg_status: status as string,
    arg_method: method as string,
    arg_instructions: instructions,
  });

  if (error) {
    // 42501 is the function's membership check. The resolver already checked
    // membership, so this only fires if it was removed mid-request.
    if (error.code === "42501") {
      return apiError(
        403,
        "forbidden",
        "You are not a member of this owner.",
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

    console.error("[api] publish_service failed", { requestId, error });
    reportError(error, {
      where: "api.publish_service",
      requestId,
      ownerId: auth.actor.ownerId,
      userId: auth.actor.userId,
    });
    return apiError(
      500,
      "internal_error",
      "Could not publish the service.",
      requestId,
    );
  }

  // publish_service RETURNS TABLE, so supabase-js hands back an array.
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.service_id) {
    console.error("[api] publish_service returned no row", { requestId, data });
    reportError(new Error("publish_service returned no row"), {
      where: "api.publish_service",
      requestId,
      ownerId: auth.actor.ownerId,
    });
    return apiError(
      500,
      "internal_error",
      "Could not publish the service.",
      requestId,
    );
  }

  const { data: service, error: readError } = await adminClient()
    .from("services")
    .select(SERVICE_COLUMNS)
    .eq("id", row.service_id)
    .maybeSingle<ServiceRow>();

  if (readError || !service) {
    console.error("[api] published service not readable", {
      requestId,
      serviceId: row.service_id,
      readError,
    });
    reportError(readError ?? new Error("published service not readable"), {
      where: "api.publish_service_read",
      requestId,
      serviceId: row.service_id,
    });
    return apiError(
      500,
      "internal_error",
      "The service was published but could not be read back.",
      requestId,
    );
  }

  // 201 only on a real insert. An update and a no-op are both 200, because in
  // both cases the resource already existed.
  return apiSuccess(
    { ...toOwnerService(service), unchanged: row.unchanged === true },
    requestId,
    row.created === true ? 201 : 200,
  );
}
