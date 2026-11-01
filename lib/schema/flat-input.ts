// The HTTP method the gateway uses to call a provider, and the input shape a
// GET service is allowed to declare.
//
// Agents always call Varis with POST /v1/invocations. The gateway then calls the
// provider's endpoint_url with the service's method. A GET carries its input
// in the query string, which has no nesting, so a GET service's input schema
// must be flat: top-level strings, numbers, booleans, literal unions, and
// arrays of those.
//
// Shared by the publish and update API, the dashboard's publish action, and
// the create-service modal, so all three reject the same schemas. The SDK's
// generator enforces the same rule at build time. Plain TypeScript with no
// server imports, because the modal runs it in the browser.

export const SERVICE_METHODS = ["GET", "POST"] as const;

export type ServiceMethod = (typeof SERVICE_METHODS)[number];

/** Mirrors the column default on services.method. */
export const DEFAULT_SERVICE_METHOD: ServiceMethod = "GET";

export function isServiceMethod(value: unknown): value is ServiceMethod {
  return SERVICE_METHODS.includes(value as ServiceMethod);
}

/** A problem with a GET input schema. `path` is relative to the schema root. */
export type FlatInputProblem = { path: string; message: string };

const SCALAR_TYPES = new Set(["string", "number", "integer", "boolean"]);

/** Root keywords that can smuggle structure past a check of `properties`. */
const COMPOSITE_ROOT_KEYWORDS = [
  "$ref",
  "allOf",
  "anyOf",
  "oneOf",
  "not",
  "if",
  "patternProperties",
  "dependentSchemas",
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLiteral(value: unknown): boolean {
  return typeof value === "string" || typeof value === "number" ||
    typeof value === "boolean";
}

/**
 * One value a query parameter can carry: a scalar type, a literal, or a union
 * of those. null is excluded because a query string cannot express it; an
 * optional field is the way to say "may be absent".
 */
function isScalarSchema(schema: unknown): boolean {
  if (!isPlainObject(schema)) return false;

  if ("const" in schema) return isLiteral(schema.const);

  if (Array.isArray(schema.enum)) {
    return schema.enum.length > 0 && schema.enum.every(isLiteral);
  }

  const union = schema.anyOf ?? schema.oneOf;
  if (Array.isArray(union)) {
    return union.length > 0 && union.every(isScalarSchema);
  }

  return typeof schema.type === "string" && SCALAR_TYPES.has(schema.type);
}

function isFlatProperty(schema: unknown): boolean {
  if (isScalarSchema(schema)) return true;
  // A single `items` schema only. A tuple (`items` as an array) has positions,
  // and repeated query keys have none.
  return isPlainObject(schema) && schema.type === "array" &&
    isScalarSchema(schema.items);
}

/**
 * Every reason `schema` cannot be a GET service's input. Empty means it can.
 *
 * Keys the schema does not declare are dropped by the gateway rather than
 * encoded, so `additionalProperties: true` is allowed. A schema for
 * additionalProperties is not, because it describes values the gateway would
 * have to encode without knowing their shape.
 */
export function flatInputProblems(schema: unknown): FlatInputProblem[] {
  if (!isPlainObject(schema) || schema.type !== "object") {
    return [{
      path: "",
      message: 'must have a top-level type of "object" for a GET service',
    }];
  }

  const problems: FlatInputProblem[] = [];

  for (const keyword of COMPOSITE_ROOT_KEYWORDS) {
    if (keyword in schema) {
      problems.push({
        path: `/${keyword}`,
        message: `is not supported for a GET service. List every field under properties.`,
      });
    }
  }

  if (isPlainObject(schema.additionalProperties)) {
    problems.push({
      path: "/additionalProperties",
      message: "must be true or false for a GET service, not a schema",
    });
  }

  const properties = schema.properties ?? {};
  if (!isPlainObject(properties)) {
    problems.push({ path: "/properties", message: "must be an object" });
    return problems;
  }

  for (const [key, property] of Object.entries(properties)) {
    if (!isFlatProperty(property)) {
      problems.push({
        path: `/properties/${key}`,
        message:
          "must be a string, number, boolean, literal union, or an array of those. A GET service sends its input as query parameters, which cannot nest. Use POST for structured input.",
      });
    }
  }

  return problems;
}
