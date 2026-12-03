import "server-only";
import { API_V1_URL } from "@/lib/constants";
import { createSignedToken, readSignedToken } from "@/lib/token-signing";

// The download link get_skill hands an agent: GET /v1/skills/bundles/{token}
// serves that agent's bundle of one version as a .tar.gz.
//
// Like the funding link (lib/payments/funding-link.ts), the token carries
// everything, signed (lib/token-signing.ts): the version, the fingerprint
// the bundle is built for, and when the link stops working. No database
// row, and no credential: whoever holds the link within its 10 minutes gets
// that bundle, the same files get_skill would return inline.

/** How long a link works: enough to run the command, too short to pass around. */
export const BUNDLE_LINK_TTL_SECONDS = 10 * 60;

type BundleLinkPayload = {
  /** Format version, so the shape can change without misreading old links. */
  v: 1;
  /** The skill version. */
  s: string;
  /** The fingerprint the bundle carries. */
  f: string;
  /** Expiry, in seconds since the epoch. */
  e: number;
};

export type BundleLink = { versionId: string; fingerprint: string; expiresAt: Date };

export type ReadBundleLinkResult =
  | { status: "valid"; link: BundleLink }
  | { status: "expired" }
  | { status: "invalid" };

/** A link to one agent's bundle of a version, valid for 10 minutes. */
export function createBundleLink(args: { versionId: string; fingerprint: string; now?: Date }): {
  url: string;
  expiresAt: Date;
} {
  const now = args.now ?? new Date();
  const payload: BundleLinkPayload = {
    v: 1,
    s: args.versionId,
    f: args.fingerprint,
    e: Math.floor(now.getTime() / 1000) + BUNDLE_LINK_TTL_SECONDS,
  };
  return {
    url: `${API_V1_URL}/skills/bundles/${createSignedToken(payload)}`,
    expiresAt: new Date(payload.e * 1000),
  };
}

/** Checks a token's signature, shape, and expiry. Never throws on bad input. */
export function readBundleLink(token: string, now: Date = new Date()): ReadBundleLinkResult {
  const payload = readSignedToken(token);
  if (!isPayload(payload)) return { status: "invalid" };
  const expiresAt = new Date(payload.e * 1000);
  if (expiresAt.getTime() <= now.getTime()) return { status: "expired" };
  return { status: "valid", link: { versionId: payload.s, fingerprint: payload.f, expiresAt } };
}

function isPayload(value: unknown): value is BundleLinkPayload {
  if (typeof value !== "object" || value === null) return false;
  const p = value as Record<string, unknown>;
  return p.v === 1 &&
    typeof p.s === "string" && /^var_skvr_[0-9A-Za-z]{14}$/.test(p.s) &&
    typeof p.f === "string" && /^var_fgpt_[0-9A-Za-z]{14}$/.test(p.f) &&
    Number.isSafeInteger(p.e);
}
