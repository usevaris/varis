import "server-only";
import { hkdfSync } from "node:crypto";

/**
 * One secret, INVOCATION_DATA_KEY, protects what Varis keeps about an
 * invocation's data: the input fingerprint and the stored output.
 *
 * Each use gets its own key, derived with HKDF-SHA256 under a label naming
 * the purpose. The raw secret never goes into HMAC and AES-GCM both: reusing
 * one key across two algorithms is what key separation forbids, and a derived
 * key reveals nothing about the secret or its sibling.
 *
 * Generate the secret with:
 *   openssl rand -base64 32
 *
 * Rotating it breaks both uses at once, which is acceptable because rotation
 * only happens on a compromise, when both must change anyway: same-key
 * retries of calls from the last 48 hours become conflicts, and outputs from
 * the last 24 hours can't be decrypted unless the old secret is kept for that
 * long under a new key version.
 */
export type InvocationKeyPurpose = "input-hash" | "output-encryption";

/** 32 bytes, derived for one purpose. */
export function deriveInvocationKey(purpose: InvocationKeyPurpose): Buffer {
  const encoded = process.env.INVOCATION_DATA_KEY;
  if (!encoded) throw new Error("INVOCATION_DATA_KEY is not set");
  const secret = Buffer.from(encoded, "base64");
  if (secret.length < 32) {
    throw new Error("INVOCATION_DATA_KEY must be at least 32 bytes, base64");
  }
  return Buffer.from(
    hkdfSync("sha256", secret, Buffer.alloc(0), `varis/${purpose}/v1`, 32),
  );
}
