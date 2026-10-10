// app/api/v1/services/_lib/service-fields.ts
//
// Field validation shared by publish and update.
//
// Extracted because the two operations validate the same fields under
// different rules: publish requires almost all of them, update requires none
// but validates whatever is present. Writing the checks twice means the day
// you tighten the description minimum in one place and not the other.
//
// Each validator appends to a shared error list rather than returning early,
// so a caller gets every problem in one response. A developer fixing one field
// per round trip is a bad afternoon.

import type { ErrorDetail } from "@/lib/api/response";
import { isPrivateAddress } from "@/lib/gateway/endpoint-address";
import {
  flatInputProblems,
  isServiceMethod,
  SERVICE_METHODS,
} from "@/lib/schema/flat-input";

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const MAX_SLUG = 64;
export const MAX_NAME = 128;
export const MIN_DESCRIPTION = 20;
export const MAX_DESCRIPTION = 1024;
/** Mirrors services_instructions_valid and ServiceInput in openapi.yaml. */
export const MAX_INSTRUCTIONS = 2000;

/** Mirrors the services_type_valid check constraint and ServiceType in openapi.yaml. */
export const SERVICE_TYPES = [
  "data",
  "content",
  "tool",
  "skill",
  "compute",
  "memory",
  "storage",
  "model",
  "messaging",
] as const;

export const SERVICE_STATUSES = ["draft", "published", "disabled"] as const;

export type ServiceType = (typeof SERVICE_TYPES)[number];
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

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

export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Collects field errors. One per call site, passed to each validator. */
export class FieldErrors {
  readonly items: ErrorDetail[] = [];

  add(path: string, message: string) {
    this.items.push({ path, message });
  }

  get ok() {
    return this.items.length === 0;
  }
}

export function checkSlug(value: unknown, errors: FieldErrors) {
  if (typeof value !== "string" || value.length === 0) {
    errors.add("/slug", "must be a non-empty string");
  } else if (value.length > MAX_SLUG) {
    errors.add("/slug", `must be at most ${MAX_SLUG} characters`);
  } else if (!SLUG_PATTERN.test(value)) {
    errors.add("/slug", "must be lowercase words joined by single hyphens");
  }
}

export function checkName(value: unknown, errors: FieldErrors) {
  if (typeof value !== "string" || value.trim().length === 0) {
    errors.add("/name", "must be a non-empty string");
  } else if (value.length > MAX_NAME) {
    errors.add("/name", `must be at most ${MAX_NAME} characters`);
  }
}

/**
 * The highest-leverage field a provider writes. An agent reads it to choose
 * between services, and it is half the search index, so a one-word description
 * is the same as none.
 */
export function checkDescription(value: unknown, errors: FieldErrors) {
  if (typeof value !== "string" || value.trim().length === 0) {
    errors.add("/description", "is required");
  } else if (value.trim().length < MIN_DESCRIPTION) {
    errors.add(
      "/description",
      `must be at least ${MIN_DESCRIPTION} characters. Agents choose services by reading it.`,
    );
  } else if (value.length > MAX_DESCRIPTION) {
    errors.add("/description", `must be at most ${MAX_DESCRIPTION} characters`);
  }
}

/**
 * Optional. How an agent should use the service, when the input alone
 * doesn't say. null, or a blank string, means none.
 */
export function checkInstructions(value: unknown, errors: FieldErrors) {
  if (value === null) return;
  if (typeof value !== "string") {
    errors.add("/instructions", "must be a string or null");
  } else if (value.trim().length > MAX_INSTRUCTIONS) {
    errors.add(
      "/instructions",
      `must be at most ${MAX_INSTRUCTIONS} characters`,
    );
  }
}

export function checkServiceType(value: unknown, errors: FieldErrors) {
  if (!SERVICE_TYPES.includes(value as ServiceType)) {
    errors.add("/service_type", `must be one of: ${SERVICE_TYPES.join(", ")}`);
  }
}

export function checkStatus(value: unknown, errors: FieldErrors) {
  if (!SERVICE_STATUSES.includes(value as ServiceStatus)) {
    errors.add("/status", `must be one of: ${SERVICE_STATUSES.join(", ")}`);
  }
}

export function checkCategories(value: unknown, errors: FieldErrors) {
  if (!Array.isArray(value) || value.length === 0) {
    errors.add("/categories", "must list at least one category slug");
  } else if (!value.every((c) => typeof c === "string" && c.length > 0)) {
    errors.add("/categories", "must contain only non-empty strings");
  }
}

export function checkSchema(
  value: unknown,
  field: "input_schema" | "output_schema",
  errors: FieldErrors,
) {
  if (!isPlainObject(value)) {
    errors.add(`/${field}`, "must be a JSON Schema object");
  } else if (typeof value.type !== "string") {
    errors.add(`/${field}`, "must declare a top-level type");
  }
}

export function checkEndpointUrl(value: unknown, errors: FieldErrors) {
  if (typeof value !== "string" || value.length === 0) {
    errors.add("/endpoint_url", "must be a non-empty string");
    return;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    errors.add("/endpoint_url", "must be a valid absolute URL");
    return;
  }

  if (parsed.protocol !== "https:") {
    errors.add("/endpoint_url", "must use https");
  }
  // The endpoint is where the gateway sends the call, not how. A GET service's
  // input becomes the query string, so a query here would collide with it.
  // Declare those values as input fields instead.
  if (parsed.search !== "" || value.includes("?")) {
    errors.add(
      "/endpoint_url",
      "must not include a query string. Declare query values as input_schema properties.",
    );
  }
  if (parsed.hash !== "" || value.includes("#")) {
    errors.add("/endpoint_url", "must not include a fragment");
  }
  // isPrivateAddress covers private IPs written out, such as 10.0.0.5 or
  // [::1]. A hostname that resolves privately is caught on every call instead
  // (lib/gateway/endpoint-address.ts), because DNS can change after publish.
  if (BLOCKED_HOSTS.has(parsed.hostname) || isPrivateAddress(parsed.hostname)) {
    errors.add(
      "/endpoint_url",
      "must be publicly reachable, not a local address",
    );
  }
  // Catches a template literal built from an unset environment variable, which
  // is the usual way a broken URL reaches production.
  if (value.includes("undefined") || value.includes("null")) {
    errors.add("/endpoint_url", "contains an unresolved value");
  }
}

export function checkPriceCents(value: unknown, errors: FieldErrors) {
  if (!Number.isInteger(value)) {
    errors.add("/price_cents", "must be an integer number of US cents");
  } else if ((value as number) < 0) {
    errors.add("/price_cents", "must not be negative");
  }
}

export function checkVersion(value: unknown, errors: FieldErrors) {
  if (typeof value !== "string" || value.length === 0) {
    errors.add("/version", "must be a non-empty string");
  }
}

export function checkMethod(value: unknown, errors: FieldErrors) {
  if (!isServiceMethod(value)) {
    errors.add("/method", `must be one of: ${SERVICE_METHODS.join(", ")}`);
  }
}

/**
 * A GET service sends its input as query parameters, so the input schema must
 * be flat. Call only once input_schema itself has passed checkSchema, so a
 * malformed schema reports once rather than twice.
 */
export function checkGetInput(inputSchema: unknown, errors: FieldErrors) {
  for (const problem of flatInputProblems(inputSchema)) {
    errors.add(`/input_schema${problem.path}`, problem.message);
  }
}
