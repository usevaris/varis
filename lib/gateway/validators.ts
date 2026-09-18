import "server-only";
import Ajv, { type ErrorObject, type ValidateFunction } from "ajv";
import addFormats from "ajv-formats";

/**
 * Compiled input and output validators for a service, cached by the service's
 * content_hash. The hash covers both schemas, so editing either one produces a
 * new key and the stale entry is simply never read again.
 */

export type ServiceValidators = {
  input: ValidateFunction;
  output: ValidateFunction;
};

/** Oldest entries are evicted past this, so stale hashes cannot pile up. */
const MAX_CACHED_SERVICES = 1000;

const cache = new Map<string, ServiceValidators>();

function newAjv() {
  // strict: false so a provider's unknown keyword does not throw at compile
  // time. A fresh instance per compile, because Ajv keeps every compiled schema
  // and rejects a second schema with the same $id.
  const ajv = new Ajv({ strict: false, allErrors: true });
  addFormats(ajv);
  return ajv;
}

function compile(
  inputSchema: unknown,
  outputSchema: unknown,
): ServiceValidators {
  const ajv = newAjv();
  return {
    input: ajv.compile(inputSchema as object),
    output: ajv.compile(outputSchema as object),
  };
}

/**
 * Throws if either schema does not compile. A null content_hash (a service
 * that never went through publish_service) compiles without caching.
 */
export function validatorsFor(service: {
  content_hash: string | null;
  input_schema: unknown;
  output_schema: unknown;
}): ServiceValidators {
  const key = service.content_hash;
  if (!key) return compile(service.input_schema, service.output_schema);

  const cached = cache.get(key);
  if (cached) return cached;

  const compiled = compile(service.input_schema, service.output_schema);
  if (cache.size >= MAX_CACHED_SERVICES) {
    cache.delete(cache.keys().next().value!);
  }
  cache.set(key, compiled);
  return compiled;
}

/** Agent-facing shape of an Ajv error. */
export function describeErrors(errors: ErrorObject[] | null | undefined) {
  return (errors ?? []).map((e) => ({
    path: e.instancePath || "/",
    message: e.message ?? "is invalid",
  }));
}

/** Test hook. */
export function clearValidatorCache() {
  cache.clear();
}
