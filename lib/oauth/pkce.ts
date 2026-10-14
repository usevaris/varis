import { createHash } from "node:crypto";

// PKCE (RFC 7636), S256 only.
//
// The client makes a random verifier and sends only its SHA-256 hash, the
// challenge, with the authorisation request. It sends the verifier itself with
// the token request. A stolen authorisation code is useless without it.

/**
 * 43 to 128 characters from the unreserved set (RFC 7636 section 4.1). An
 * S256 challenge is the 43-character base64url of a SHA-256 digest.
 */
const VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;
const CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** The S256 challenge for a verifier: base64url(SHA-256(ASCII verifier)), unpadded. */
export function s256(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

export function isCodeVerifier(value: string): boolean {
  return VERIFIER_PATTERN.test(value);
}

export function isS256Challenge(value: string): boolean {
  return CHALLENGE_PATTERN.test(value);
}
