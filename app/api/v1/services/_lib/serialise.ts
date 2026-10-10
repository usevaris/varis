// app/api/v1/services/_lib/serialize.ts
//
// One place that turns a services row into the Service shape from openapi.yaml.
//
// Two shapes, one difference: endpoint_url and method. A caller who owns the
// service gets them; discovery never does. A consumer learns what a service does and what it
// costs, never where it lives, because routing is the gateway's job.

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

function base(row: ServiceRow) {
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
  };
}

/** For the service's own owner. Includes endpoint_url and method. */
export function toOwnerService(row: ServiceRow) {
  return { ...base(row), method: row.method, endpoint_url: row.endpoint_url };
}

/** For anyone else. No endpoint_url or method: agents always POST /v1/invoke. */
export function toPublicService(row: ServiceRow) {
  return base(row);
}

export type { ServiceRow };
