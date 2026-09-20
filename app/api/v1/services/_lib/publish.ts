// POST /v1/services
//
// Upserts on (owner_id, slug). This route assumes the SDK and CLI already
// caught duplicate slugs within a publish run, so the server does not ask:
// publish_service is idempotent by design and returns created, updated, or
// unchanged.

import { adminClient } from "@/lib/supabase/admin";
import {
  apiError,
  apiSuccess,
  type ErrorDetail,
  newRequestId,
} from "@/lib/api/response";
import { creditsToCents } from "@/lib/money";
import { requireDeveloperActor, SCOPES } from "@/lib/supabase/gateway-actor";

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_SLUG = 64;
const MAX_NAME = 128;
const MIN_DESCRIPTION = 20;
const MAX_DESCRIPTION = 1024;

/**
 * Hosts a published endpoint can never live on. A developer publishing while
 * testing locally would otherwise register a URL only their own machine can
 * reach, and every invocation would fail with provider_error for reasons
 * invisible from their side.
 */
const BLOCKED_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "host.docker.internal",
]);

/** Mirrors ServiceInput in openapi.yaml. */
type PublishBody = {
  slug?: unknown;
  name?: unknown;
  description?: unknown;
  service_type?: unknown;
  categories?: unknown;
  input_schema?: unknown;
  output_schema?: unknown;
  endpoint_url?: unknown;
  price_cents?: unknown;
  version?: unknown;
  status?: unknown;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validates the body and returns either the typed values or every problem at
 * once. Returning all of them matters for the CLI: a developer fixing one
 * field per publish round trip is a bad afternoon.
 */
function validate(body: PublishBody) {
  const errors: ErrorDetail[] = [];
  const bad = (path: string, message: string) => errors.push({ path, message });

  const slug = body.slug;
  if (typeof slug !== "string" || slug.length === 0) {
    bad("/slug", "must be a non-empty string");
  } else if (slug.length > MAX_SLUG) {
    bad("/slug", `must be at most ${MAX_SLUG} characters`);
  } else if (!SLUG_PATTERN.test(slug)) {
    bad("/slug", "must be lowercase words joined by single hyphens");
  }

  const name = body.name;
  if (typeof name !== "string" || name.trim().length === 0) {
    bad("/name", "must be a non-empty string");
  } else if (name.length > MAX_NAME) {
    bad("/name", `must be at most ${MAX_NAME} characters`);
  }

  // Required, and long enough to be worth reading. The description is what an
  // agent reads when choosing between services, and it is half the search
  // index. A one-word description is the same as none.
  const description = body.description;
  if (typeof description !== "string" || description.trim().length === 0) {
    bad("/description", "is required");
  } else if (description.trim().length < MIN_DESCRIPTION) {
    bad(
      "/description",
      `must be at least ${MIN_DESCRIPTION} characters. Agents choose services by reading it.`,
    );
  } else if (description.length > MAX_DESCRIPTION) {
    bad("/description", `must be at most ${MAX_DESCRIPTION} characters`);
  }

  const serviceType = body.service_type;
  if (typeof serviceType !== "string" || serviceType.length === 0) {
    bad("/service_type", "must be a non-empty string");
  }

  // An empty category list is rejected here rather than only in SQL, so the
  // caller gets a field path instead of a bare database error. publish_service
  // enforces it again; both checks are cheap.
  const categories = body.categories;
  if (!Array.isArray(categories) || categories.length === 0) {
    bad("/categories", "must list at least one category slug");
  } else if (!categories.every((c) => typeof c === "string" && c.length > 0)) {
    bad("/categories", "must contain only non-empty strings");
  }

  for (const key of ["input_schema", "output_schema"] as const) {
    const schema = body[key];
    if (!isPlainObject(schema)) {
      bad(`/${key}`, "must be a JSON Schema object");
    } else if (typeof schema.type !== "string") {
      bad(`/${key}`, "must declare a top-level type");
    }
  }

  const endpointUrl = body.endpoint_url;
  if (typeof endpointUrl !== "string" || endpointUrl.length === 0) {
    bad("/endpoint_url", "must be a non-empty string");
  } else {
    let parsed: URL | null = null;
    try {
      parsed = new URL(endpointUrl);
    } catch {
      bad("/endpoint_url", "must be a valid absolute URL");
    }

    if (parsed) {
      if (parsed.protocol !== "https:") {
        bad("/endpoint_url", "must use https");
      }
      if (BLOCKED_HOSTS.has(parsed.hostname)) {
        bad("/endpoint_url", "must be publicly reachable, not a local address");
      }
      // Catches a template literal built from an unset environment variable,
      // which is the usual way a broken URL reaches production.
      if (endpointUrl.includes("undefined") || endpointUrl.includes("null")) {
        bad("/endpoint_url", "contains an unresolved value");
      }
    }
  }

  const priceCents = body.price_cents;
  if (!Number.isInteger(priceCents)) {
    bad("/price_cents", "must be an integer number of US cents");
  } else if ((priceCents as number) < 0) {
    bad("/price_cents", "must not be negative");
  }

  const version = body.version ?? "1.0.0";
  if (typeof version !== "string") {
    bad("/version", "must be a string");
  }

  const status = body.status ?? "published";
  if (status !== "draft" && status !== "published" && status !== "disabled") {
    bad("/status", "must be draft, published, or disabled");
  }

  if (errors.length > 0) return { ok: false as const, errors };

  return {
    ok: true as const,
    value: {
      slug: slug as string,
      name: (name as string).trim(),
      description: (description as string).trim(),
      serviceType: serviceType as string,
      categories: categories as string[],
      inputSchema: body.input_schema as Record<string, unknown>,
      outputSchema: body.output_schema as Record<string, unknown>,
      endpointUrl: endpointUrl as string,
      priceCents: priceCents as number,
      version: version as string,
      status: status as "draft" | "published" | "disabled",
    },
  };
}

export async function POST(request: Request) {
  const requestId = newRequestId();

  const auth = await requireDeveloperActor(
    request.headers.get("authorization"),
    [SCOPES.servicesWrite],
  );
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

  const parsed = validate(body);
  if (!parsed.ok) {
    return apiError(
      400,
      "invalid_request",
      "The service definition is invalid.",
      requestId,
      { details: parsed.errors },
    );
  }

  const v = parsed.value;

  const { data, error } = await adminClient().rpc("publish_service", {
    arg_owner_id: auth.actor.ownerId,
    arg_slug: v.slug,
    arg_name: v.name,
    arg_description: v.description,
    arg_service_type: v.serviceType,
    arg_category_slugs: v.categories,
    arg_input_schema: v.inputSchema,
    arg_output_schema: v.outputSchema,
    arg_endpoint_url: v.endpointUrl,
    arg_price_cents: v.priceCents,
    arg_version: v.version,
    arg_status: v.status,
  });

  if (error) {
    // 22023 is the function's own raise for an invalid argument. 23503 is a
    // foreign key violation, which here means a category slug that does not
    // exist. Both are the caller's fault, so both are 400.
    if (error.code === "22023" || error.code === "23503") {
      return apiError(400, "invalid_request", error.message, requestId);
    }

    console.error("[api] publish_service failed", { requestId, error });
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
    return apiError(
      500,
      "internal_error",
      "Could not publish the service.",
      requestId,
    );
  }

  const service = await readOwnService(row.service_id);
  if (!service) {
    console.error("[api] published service not readable", {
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
    { ...service, unchanged: row.unchanged === true },
    requestId,
    row.created === true ? 201 : 200,
  );
}

/**
 * Reads the row back for its own owner. Unlike the discovery shape, this one
 * includes endpoint_url, because the caller published it.
 */
async function readOwnService(serviceId: string) {
  const { data, error } = await adminClient()
    .from("services")
    .select(
      "id, slug, name, description, service_type, price_credits, status, version, endpoint_url, input_schema, output_schema, created_at, updated_at, service_category_assignments(category_slug)",
    )
    .eq("id", serviceId)
    .maybeSingle();

  if (error || !data) return null;

  const assignments =
    (data.service_category_assignments as { category_slug: string }[] | null) ??
      [];

  return {
    id: data.id,
    slug: data.slug,
    name: data.name,
    description: data.description,
    service_type: data.service_type,
    price_cents: creditsToCents(data.price_credits),
    status: data.status,
    version: data.version,
    endpoint_url: data.endpoint_url,
    categories: assignments.map((a) => a.category_slug),
    input_schema: data.input_schema,
    output_schema: data.output_schema,
    created_at: data.created_at,
    updated_at: data.updated_at,
  };
}
