import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// Signing the links Varis hands agents, such as a funding link or a skill
// download: a tamper-proof token that carries its own data, so a link needs
// no database row. base64url(JSON payload) "." base64url(HMAC-SHA256 of that
// string). Change any field and the signature no longer checks.
//
// Every link signs with LINK_SIGNING_SECRET. Each kind's payload has its own
// shape, checked by its reader, so one kind's token never reads as another's.

/** The environment variable holding the signing secret. */
const LINK_SIGNING_SECRET = "LINK_SIGNING_SECRET";

/** A signed token carrying `payload`. */
export function createSignedToken(payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

/**
 * A token's payload, or null when the token is malformed or its signature
 * doesn't check. The caller checks the payload's shape and expiry. Never
 * throws on bad input.
 */
export function readSignedToken(token: string): unknown {
  const [body, signature, ...rest] = token.split(".");
  if (!body || !signature || rest.length > 0) return null;

  const expected = Buffer.from(sign(body), "base64url");
  const given = Buffer.from(signature, "base64url");
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function sign(body: string): string {
  const secret = process.env[LINK_SIGNING_SECRET];
  if (!secret) throw new Error(`${LINK_SIGNING_SECRET} is not set`);
  return createHmac("sha256", secret).update(body).digest("base64url");
}
