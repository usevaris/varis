// app/api/v1/services/_lib/serialize.ts
//
// One place that turns a services row into the owner's Service shape from
// openapi.yaml: the service as its provider publishes it, with their own
// price in price_cents, endpoint_url, and method.
//
// Everyone else reads a service through searchServices in search.ts, which
// shows price_usd, the charge including the buyer fee, and never where the
// service lives, because routing is the gateway's job.

import { creditsToCents } from "@/lib/money";

/** Columns every serializer below expects to have selected. */
export const SERVICE_COLUMNS =
  "id, owner_id, slug, name, description, instructions, service_type, price_credits, status, version, method, endpoint_url, input_schema, output_schema, created_at, updated_at, service_category_assignments(category_slug)";

type ServiceRow = {
  id: string;
  owner_id: string;
  slug: string;
  name: string;
  description: string;
  instructions: string | null;
  service_type: string;
  price_credits: number;
  status: string;
  version: string;
  method: string;
  endpoint_url: string;
  input_schema: Record<string, unknown>;
  output_schema: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  service_category_assignments: { category_slug: string }[] | null;
};

/** For the service's own owner. Includes endpoint_url and method. */
export function toOwnerService(row: ServiceRow) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    instructions: row.instructions,
    service_type: row.service_type,
    price_cents: creditsToCents(row.price_credits),
    version: row.version,
    status: row.status,
    categories: (row.service_category_assignments ?? []).map(
      (a) => a.category_slug,
    ),
    input_schema: row.input_schema,
    output_schema: row.output_schema,
    created_at: row.created_at,
    updated_at: row.updated_at,
    method: row.method,
    endpoint_url: row.endpoint_url,
  };
}

export type { ServiceRow };
