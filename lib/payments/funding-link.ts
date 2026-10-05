import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { VARIS_APP_URL } from "@/lib/constants";

// The funding link an agent hands its human when the balance runs short.
//
// The person who opens it is usually signed out, and may not be a member at
// all, so the link itself carries everything: which owner to fund, how short
// the agent was, and when the link stops working. An HMAC over those fields
// makes them tamper-proof without a database row: change the owner or the
// expiry and the signature no longer checks.
//
// What the link can do is deliberately small. It opens a guest Stripe
// Checkout that credits the owner named inside it, for an amount the payer
// chooses within the usual limits. It never shows or charges the owner's
// saved cards, and it reveals nothing beyond the owner's name.
//
// Token: base64url(JSON payload) "." base64url(HMAC-SHA256 of that string).

/** How long a link works. Long enough to find a card, short enough to go stale. */
export const FUNDING_LINK_TTL_SECONDS = 30 * 60;

type FundingLinkPayload = {
  /** Format version, so the shape can change without misreading old links. */
  v: 1;
  /** The owner to credit. */
  o: string;
  /** How many credits short the agent was, to suggest an amount. */
  s: number;
  /** Expiry, in seconds since the epoch. */
  e: number;
};

export type FundingLink = {
  ownerId: string;
  shortfallCredits: number;
  expiresAt: Date;
};

export type ReadFundingLinkResult =
  | { status: "valid"; link: FundingLink }
  /**
   * Genuine, but past its expiry. Still readable, so a payer returning from a
   * Checkout they started in time can be thanked rather than turned away.
   */
  | { status: "expired"; link: FundingLink }
  | { status: "invalid" };

/** A link to /fund/<token> for this owner, valid for 30 minutes. */
export function createFundingLink(args: {
  ownerId: string;
  shortfallCredits: number;
  now?: Date;
}): string {
  const now = args.now ?? new Date();
  const payload: FundingLinkPayload = {
    v: 1,
    o: args.ownerId,
    s: Math.max(0, Math.trunc(args.shortfallCredits)),
    e: Math.floor(now.getTime() / 1000) + FUNDING_LINK_TTL_SECONDS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${VARIS_APP_URL}/fund/${body}.${sign(body)}`;
}

/** Checks a token's signature, shape, and expiry. Never throws on bad input. */
export function readFundingLink(
  token: string,
  now: Date = new Date(),
): ReadFundingLinkResult {
  const [body, signature, ...rest] = token.split(".");
  if (!body || !signature || rest.length > 0) return { status: "invalid" };

  const expected = Buffer.from(sign(body), "base64url");
  const given = Buffer.from(signature, "base64url");
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { status: "invalid" };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { status: "invalid" };
  }
  if (!isPayload(payload)) return { status: "invalid" };

  const link: FundingLink = {
    ownerId: payload.o,
    shortfallCredits: payload.s,
    expiresAt: new Date(payload.e * 1000),
  };
  return link.expiresAt.getTime() > now.getTime()
    ? { status: "valid", link }
    : { status: "expired", link };
}

function sign(body: string): string {
  const secret = process.env.FUNDING_LINK_SECRET;
  if (!secret) throw new Error("FUNDING_LINK_SECRET is not set");
  return createHmac("sha256", secret).update(body).digest("base64url");
}

function isPayload(value: unknown): value is FundingLinkPayload {
  if (typeof value !== "object" || value === null) return false;
  const p = value as Record<string, unknown>;
  return p.v === 1 &&
    typeof p.o === "string" && /^var_ownr_[0-9A-Za-z]{14}$/.test(p.o) &&
    Number.isSafeInteger(p.s) && (p.s as number) >= 0 &&
    Number.isSafeInteger(p.e);
}
