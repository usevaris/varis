import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
  currentInvocationKeyVersion,
  deriveInvocationKey,
} from "./invocation-keys";

/**
 * Successful outputs are kept for 24 hours, encrypted, in
 * private.invocation_outputs. AES-256-GCM, so a changed byte fails to decrypt
 * instead of returning someone else's data. The key is derived from
 * INVOCATION_DATA_KEY_V<n> and never reaches the database. Each output
 * records its key version, so outputs written before a rotation stay
 * readable while the old version is configured.
 *
 * Stored format: base64 of iv (12 bytes) || auth tag (16 bytes) || ciphertext.
 */

/** Outputs larger than this, as JSON, aren't stored. */
export const MAX_STORED_OUTPUT_BYTES = 4 * 1024 * 1024;

const IV_BYTES = 12;
const TAG_BYTES = 16;

export type EncryptedOutput = { ciphertext: string; keyVersion: number };

/** The output encrypted for storage, or null when it's too large to keep. */
export function encryptOutput(value: unknown): EncryptedOutput | null {
  const plaintext = Buffer.from(JSON.stringify(value), "utf8");
  // TODO: Known limitation to work on in the future.
  if (plaintext.length > MAX_STORED_OUTPUT_BYTES) return null;

  const keyVersion = currentInvocationKeyVersion();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(
    "aes-256-gcm",
    deriveInvocationKey("output-encryption", keyVersion),
    iv,
  );
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    ciphertext: Buffer.concat([iv, cipher.getAuthTag(), encrypted])
      .toString("base64"),
    keyVersion,
  };
}

/**
 * The stored output. Throws when the ciphertext was altered, or its key
 * version is no longer configured.
 */
export function decryptOutput(ciphertext: string, keyVersion: number): unknown {
  const packed = Buffer.from(ciphertext, "base64");
  const iv = packed.subarray(0, IV_BYTES);
  const tag = packed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
  const encrypted = packed.subarray(IV_BYTES + TAG_BYTES);

  const decipher = createDecipheriv(
    "aes-256-gcm",
    deriveInvocationKey("output-encryption", keyVersion),
    iv,
  );
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return JSON.parse(plaintext.toString("utf8"));
}
