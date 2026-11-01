import { createHash } from "node:crypto";

/**
 * The stored form of a bearer token: SHA-256 hex of the whole token. Must
 * match private.hash_secret, or every lookup silently misses. Agent keys,
 * device tokens, OAuth tokens, and notification tokens all go through it.
 */
export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}
