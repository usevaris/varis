import "server-only";
import { createPrivateKey, createPublicKey, sign } from "node:crypto";

/**
 * Varis signs every provider invocation with one Ed25519 private key.
 * Providers verify with the public key published at
 * /.well-known/varis-signing-keys.
 *
 * Asymmetric on purpose: providers hold nothing sensitive, so there is no
 * per-owner signing secret to store, encrypt, distribute, or rotate.
 *
 * Generate the key with:
 *   openssl genpkey -algorithm ed25519 -out varis-signing.pem
 *   base64 -i varis-signing.pem | tr -d '\n'
 *
 * Back it up. Losing it means every provider's cached public key stops
 * verifying, and there is no recovery path.
 */

const PRIVATE_KEY_B64 = process.env.VARIS_SIGNING_PRIVATE_KEY;

export const VARIS_SIGNING_KEY_ID = process.env.VARIS_SIGNING_KEY_ID ?? "k1";

/** Providers reject anything older than this. Documented, not enforced here. */
export const SIGNATURE_FRESHNESS_SECONDS = 300;

function privateKey() {
  if (!PRIVATE_KEY_B64) {
    throw new Error("VARIS_SIGNING_PRIVATE_KEY is not set");
  }
  return createPrivateKey(Buffer.from(PRIVATE_KEY_B64, "base64").toString());
}

export type SignedHeaders = {
  "X-Varis-Timestamp": string;
  "X-Varis-Signature": string;
  "X-Varis-Key-Id": string;
};

/**
 * Signs "timestamp.rawBody".
 *
 * The timestamp is inside the signed data rather than beside it. If only the
 * body were signed, a captured request would replay forever.
 *
 * Pass the exact bytes sent on the wire. Serializing twice produces different
 * key ordering and the provider's verification fails.
 */
export function signRequest(rawBody: string): SignedHeaders {
  const timestamp = Math.floor(Date.now() / 1000).toString();

  const signature = sign(
    null,
    Buffer.from(`${timestamp}.${rawBody}`),
    privateKey(),
  ).toString("base64");

  return {
    "X-Varis-Timestamp": timestamp,
    "X-Varis-Signature": signature,
    "X-Varis-Key-Id": VARIS_SIGNING_KEY_ID,
  };
}

/** SPKI PEM of the public half. Safe to publish. */
export function publicKeyPem(): string {
  return createPublicKey(privateKey())
    .export({ type: "spki", format: "pem" })
    .toString();
}
