// The single source of truth for "what does the whole service look like right
// now" — shared between the form fields, the schema builders, and the
// always-on code panel that mirrors the complete payload as it's assembled.

import {
  EMPTY_OBJECT_SCHEMA,
  fieldsToJsonSchema,
  isValidJsonSchemaObject,
  jsonSchemaToFields,
  type SchemaField,
} from "@/lib/schema/json-schema";
import { SERVICE_TYPES, type ServiceType } from "../types";
import { isServiceMethod, type ServiceMethod } from "@/lib/schema/flat-input";

export interface SchemaState {
  fields: SchemaField[];
  /** True when the schema has structure the field-list builder can't
   * represent — `raw` is then authoritative instead of `fields`. */
  lossy: boolean;
  raw: Record<string, unknown>;
}

export const EMPTY_SCHEMA_STATE: SchemaState = {
  fields: [],
  lossy: false,
  raw: EMPTY_OBJECT_SCHEMA,
};

export function schemaStateFromJson(json: unknown): SchemaState {
  if (!isValidJsonSchemaObject(json)) return EMPTY_SCHEMA_STATE;
  const { fields, lossy } = jsonSchemaToFields(json);
  return { fields, lossy, raw: json };
}

export function schemaStateToJson(state: SchemaState): Record<string, unknown> {
  if (state.lossy) return state.raw;
  // The builder edits fields only, so keep the schema's own description.
  const description = state.raw.description;
  return typeof description === "string" && description
    ? { description, ...fieldsToJsonSchema(state.fields) }
    : fieldsToJsonSchema(state.fields);
}

export interface DraftFormState {
  name: string;
  slug: string;
  description: string;
  /** Blank means none. */
  instructions: string;
  serviceType: ServiceType | "";
  endpointUrl: string;
  method: ServiceMethod;
  priceCentsText: string;
  categorySlugs: Set<string>;
  inputSchema: SchemaState;
  outputSchema: SchemaState;
}

// export function priceCreditsFromText(text: string): number {
//   const value = parseFloat(text);
//   return Number.isFinite(value) ? Math.round(value * 100) : 0;
// }

/** The full payload, shaped like what actually gets persisted/published. */
export function buildPayloadJson(
  state: DraftFormState,
): Record<string, unknown> {
  return {
    name: state.name,
    slug: state.slug,
    description: state.description,
    // Left out when blank, as varis build leaves it out of varis.json.
    ...(state.instructions.trim() && { instructions: state.instructions }),
    service_type: state.serviceType || null,
    endpoint_url: state.endpointUrl,
    method: state.method,
    price_cents: Number(state.priceCentsText),
    categories: Array.from(state.categorySlugs).sort(),
    input_schema: schemaStateToJson(state.inputSchema),
    output_schema: schemaStateToJson(state.outputSchema),
  };
}

export interface ExtractedPayload {
  name?: string;
  slug?: string;
  description?: string;
  instructions?: string;
  serviceType?: ServiceType;
  endpointUrl?: string;
  method?: ServiceMethod;
  priceCentsText?: string;
  categorySlugs?: Set<string>;
  inputSchema?: SchemaState;
  outputSchema?: SchemaState;
}

const SERVICE_TYPE_SET: readonly string[] = SERVICE_TYPES;

/**
 * Best-effort: pulls out whatever recognizable fields are present in a
 * hand-edited payload, so typing directly in the code panel flows back into
 * the form. Fields that are missing or malformed are just left out — the
 * caller merges this into existing state rather than replacing it wholesale,
 * so a typo in one field doesn't blank out the others.
 */
export function extractPayload(parsed: unknown): ExtractedPayload {
  if (typeof parsed !== "object" || parsed === null) return {};
  const obj = parsed as Record<string, unknown>;
  const result: ExtractedPayload = {};

  if (typeof obj.name === "string") result.name = obj.name;
  if (typeof obj.slug === "string") result.slug = obj.slug.toLowerCase();
  if (typeof obj.description === "string") result.description = obj.description;
  if (typeof obj.instructions === "string") {
    result.instructions = obj.instructions;
  } else if (obj.instructions === null) {
    result.instructions = "";
  }
  if (
    typeof obj.service_type === "string" &&
    SERVICE_TYPE_SET.includes(obj.service_type)
  ) {
    result.serviceType = obj.service_type as ServiceType;
  }
  if (typeof obj.endpoint_url === "string") {
    result.endpointUrl = obj.endpoint_url;
  }
  if (isServiceMethod(obj.method)) result.method = obj.method;
  if (
    typeof obj.price_credits === "number" && Number.isFinite(obj.price_credits)
  ) {
    result.priceCentsText = (obj.price_credits / 100).toString();
  }
  if (
    Array.isArray(obj.categories) &&
    obj.categories.every((c): c is string => typeof c === "string")
  ) {
    result.categorySlugs = new Set(obj.categories);
  }
  if (isValidJsonSchemaObject(obj.input_schema)) {
    result.inputSchema = schemaStateFromJson(obj.input_schema);
  }
  if (isValidJsonSchemaObject(obj.output_schema)) {
    result.outputSchema = schemaStateFromJson(obj.output_schema);
  }

  return result;
}
