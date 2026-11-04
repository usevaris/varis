import "server-only";
import { hkdfSync } from "node:crypto";

/**
 * The secrets that protect what Varis keeps about an invocation's data: the
 * input fingerprint and the stored output.
 *
 * VERSIONED. Each secret lives in its own env variable,
 * INVOCATION_DATA_KEY_V1, INVOCATION_DATA_KEY_V2, and so on, and its number is
 * its version. New data always uses the highest version; older versions stay
 * readable for as long as their variables exist.
 *
 * To rotate: add the next version and deploy. New outputs and fingerprints
 * use it at once, and data written under the old one keeps working. Remove
 * the old variable 48 hours later, once every output it encrypted (kept 24
 * hours) and every key it fingerprinted (reserved 48 hours) is gone.
 * Forgetting to remove it is harmless: nothing new uses it.
 *
 * DERIVED, NOT RAW. Each purpose gets its own key, derived from the secret
 * with HKDF-SHA256 under a label naming the purpose. The raw secret never
 * goes into HMAC and AES-GCM both: reusing one key across two algorithms is
 * what key separation forbids, and a derived key reveals nothing about the
 * secret or its sibling.
 *
 * Generate each secret with:
 *   openssl rand -base64 32
 */
export type InvocationKeyPurpose = "input-hash" | "output-encryption";

const SECRET_ENV_PATTERN = /^INVOCATION_DATA_KEY_V([1-9]\d*)$/;

/** Every configured version, newest first. Throws when none is set. */
export function invocationKeyVersions(): number[] {
  const versions = Object.keys(process.env)
    .map((name) => SECRET_ENV_PATTERN.exec(name)?.[1])
    .filter((version): version is string => version !== undefined)
    .map(Number)
    .sort((a, b) => b - a);
  if (versions.length === 0) {
    throw new Error("No INVOCATION_DATA_KEY_V<n> is set");
  }
  return versions;
}

/** The version new data is written under: the highest configured. */
export function currentInvocationKeyVersion(): number {
  return invocationKeyVersions()[0];
}

/** 32 bytes for one purpose, from one version's secret. */
export function deriveInvocationKey(
  purpose: InvocationKeyPurpose,
  version: number = currentInvocationKeyVersion(),
): Buffer {
  return Buffer.from(
    hkdfSync(
      "sha256",
      readSecret(version),
      Buffer.alloc(0),
      `varis/${purpose}/v1`,
      32,
    ),
  );
}

function readSecret(version: number): Buffer {
  const name = `INVOCATION_DATA_KEY_V${version}`;
  const encoded = process.env[name];
  if (!encoded) throw new Error(`${name} is not set`);
  const secret = Buffer.from(encoded, "base64");
  if (secret.length < 32) {
    throw new Error(`${name} must be at least 32 bytes, base64`);
  }
  return secret;
}
