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

/** What gets signed, besides the timestamp. */
export type SignedRequest = {
  /** The invocation the request is for, also sent as X-Varis-Invocation-Id. */
  invocationId: string;
  method: "GET" | "POST";
  /** The path and query exactly as sent, e.g. "/v1/weather?city=Lagos". */
  pathAndQuery: string;
  /** The exact body bytes sent. Empty for GET. */
  rawBody: string;
};

/**
 * The string the signature covers (D18):
 * `${timestamp}.${invocationId}.${method}.${pathAndQuery}.${rawBody}`.
 *
 * A contract with every SDK: changing it is a breaking release. Exported so
 * tests and providers build it the same way. The SDK's requests.verify
 * rebuilds it from the incoming request. SDK 1.x also accepts the string
 * without the invocation ID, which the gateway signed until this cutover;
 * 2.0.0 drops that fallback.
 *
 * Why each part is there:
 *   - timestamp: inside the signed data, so a captured request cannot replay
 *     past the freshness window.
 *   - invocationId: binds the request to the invocation its notification
 *     token belongs to, so a captured request can't be passed off as another
 *     call's.
 *   - method and pathAndQuery: a captured request cannot be replayed to a
 *     different endpoint at the same provider, or with a changed query. A GET
 *     has no body, so without the query its signature would cover nothing.
 *   - The host is left out, so a proxy that rewrites the host does not break
 *     verification. A proxy that rewrites the path does.
 */
export function signedString(timestamp: string, request: SignedRequest) {
  return `${timestamp}.${request.invocationId}.${request.method}.${request.pathAndQuery}.${request.rawBody}`;
}

/**
 * Pass the exact path, query, and body bytes sent on the wire. Serializing
 * twice produces different key ordering and the provider's verification fails.
 */
export function signRequest(request: SignedRequest): SignedHeaders {
  const timestamp = Math.floor(Date.now() / 1000).toString();

  const signature = sign(
    null,
    Buffer.from(signedString(timestamp, request)),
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
