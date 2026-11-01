import "server-only";
import { createHmac } from "node:crypto";
import { deriveInvocationKey, invocationKeyVersions } from "./invocation-keys";

/**
 * A fingerprint of an invocation's input, stored on public.invocations as
 * input_hash. A retry with the same idempotency key and a different input is
 * a conflict rather than a replay, and this is how the gateway tells them
 * apart without storing the input.
 *
 * Keyed with a key derived from INVOCATION_DATA_KEY_V<n>, not a plain SHA-256: a small input such as
 * {"approve": true} could otherwise be recovered by hashing guesses.
 *
 * Canonical first, so the same input always hashes the same: object keys are
 * sorted at every level, arrays keep their order, and there is no whitespace.
 * A missing input is {}, as the gateway treats it.
 */
export function hashInput(
  input: unknown,
  keyVersion?: number,
): string {
  return createHmac("sha256", deriveInvocationKey("input-hash", keyVersion))
    .update(toCanonicalJson(input === undefined ? {} : input))
    .digest("hex");
}

/**
 * Whether a stored fingerprint is this input's, under any configured key
 * version. A row fingerprinted before a rotation still matches its retry.
 */
export function inputMatchesHash(input: unknown, storedHash: string): boolean {
  return invocationKeyVersions().some(
    (version) => hashInput(input, version) === storedHash,
  );
}

/** JSON with object keys sorted at every level. Same rules as JSON.stringify otherwise. */
export function toCanonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => toCanonicalJson(item ?? null)).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.keys(value)
      .sort()
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .map((key) =>
        `${JSON.stringify(key)}:${
          toCanonicalJson((value as Record<string, unknown>)[key])
        }`
      );
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}
