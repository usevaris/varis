// Rate limits: one Postgres fixed-window counter, public.hit_rate_limit,
// behind every limited endpoint. No new infrastructure.
//
// HOW A LIMITED REQUEST FLOWS
//   1. The route calls hitRateLimit(name, subject) near its start. For the
//      gateway and MCP this is after authentication, so only a real agent
//      can use up its own limit.
//   2. hitRateLimit builds the bucket '<name>:<subject>' and calls
//      public.hit_rate_limit with the limit and window from RATE_LIMITS.
//   3. The database adds one to that bucket's count for the current window
//      and says whether the count is within the limit. See
//      private.rate_limit_windows for a worked example.
//   4. Within the limit, the route carries on as before. Over it, the route
//      answers 429 with Retry-After (rateLimitedResponse, or the endpoint's
//      own error shape) and does nothing else.
//
// WHO IS COUNTED: the subject
//   limit          subject            where
//   invoke         agent ID           app/api/v1/invocations/_lib/create.ts
//                                     app/api/v1/invocations/[invocation_id]/_lib/retrieve.ts
//   mcp            agent ID           app/api/v1/mcp/_lib/auth.ts
//   notification   invocation ID      app/api/v1/invocations/[invocation_id]/notifications/_lib/receive.ts
//   deviceCode     ip:<hmac of IP>    app/api/v1/cli/device/_lib/code.ts
//   deviceToken    ip:<hmac of IP>    app/api/v1/cli/device/_lib/token.ts
//   fundPage       ip:<hmac of IP>    app/fund/[token]/page.tsx
//   fundCheckout   ip:<hmac of IP>    app/fund/[token]/actions.ts
//   oauthAuthorise ip:<hmac of IP>    app/api/v1/oauth/_lib/authorise.ts
//   grantCoupon    user ID            lib/payments/grant-coupons.ts
//   skillIntake    ip:<hmac of IP>    app/api/skill-intakes/_lib/submit.ts
//   skillIntakeAcknowledgement
//                  "all"              app/api/skill-intakes/_lib/submit.ts
//
// Each subject has its own count. One busy agent or one noisy IP never uses
// up anyone else's limit.
//
// Not here, because the browser talks to Supabase Auth directly and this
// server never sees those requests: sign-up and sign-in. Supabase Auth limits
// them per IP (auth.rate_limit in supabase/config.toml, and Authentication,
// Rate Limits in the production dashboard).

import "server-only";
import { createHmac } from "node:crypto";
import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { apiError } from "@/lib/api/response";

/**
 * Every limit, in one place. A limit is a code change, never a migration.
 *
 * - invoke, mcp: per agent. Generous: they stop a runaway loop, not a busy
 *   agent. Spend limits and the balance cap the money.
 * - deviceCode: per IP. A developer signs in a few times a month.
 * - deviceToken: per IP. The CLI polls every 5 seconds, 12 a minute, so 60
 *   leaves room for several developers behind one address.
 * - fundPage, fundCheckout: per IP. A person opens a funding link a few
 *   times and pays once or twice.
 * - oauthAuthorise: per IP. Each request fetches a client's metadata
 *   document, so this also caps how often Varis can be made to fetch one.
 *   A user connects a client a few times; 30 a minute is generous.
 * - notification: per invocation. The SDK reports every 30 seconds; 120 a
 *   minute stops a provider's loop without touching a working one.
 * - grantCoupon: per user. Codes are 8 characters of base32, so guessing
 *   is already hopeless; this keeps it that way. Someone with a real code
 *   needs one try, two with a typo.
 * - skillIntake: per IP. A creator fills in the intake form once, maybe
 *   twice to fix a typo. Counts repeat submissions too.
 * - skillIntakeAcknowledgement: one bucket for everyone. Caps the emails the
 *   intake form can make Varis send, so a flood of fake addresses can't burn
 *   the sending domain's reputation. Over it, the intake is still recorded.
 * - skillBundle: per IP. Each download rebuilds the archive from Storage, so
 *   this stops one link being fetched in a loop; an agent needs one, a
 *   machine installing for several agents a few.
 */
export const RATE_LIMITS = {
  invoke: { limit: 120, windowSeconds: 60 },
  mcp: { limit: 300, windowSeconds: 60 },
  notification: { limit: 120, windowSeconds: 60 },
  deviceCode: { limit: 10, windowSeconds: 600 },
  deviceToken: { limit: 60, windowSeconds: 60 },
  fundPage: { limit: 60, windowSeconds: 60 },
  fundCheckout: { limit: 10, windowSeconds: 600 },
  oauthAuthorise: { limit: 30, windowSeconds: 60 },
  grantCoupon: { limit: 10, windowSeconds: 3600 },
  skillIntake: { limit: 5, windowSeconds: 600 },
  skillIntakeAcknowledgement: { limit: 100, windowSeconds: 3600 },
  skillBundle: { limit: 30, windowSeconds: 60 },
} as const;

export type RateLimitName = keyof typeof RATE_LIMITS;

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

type Hit = { allowed: boolean; retry_after_seconds: number };

/**
 * Counts one request by `subject` against the named limit.
 *
 * Fails open: if the counter can't be reached, the request goes through and
 * the error is logged. A rate limit that takes the gateway down with the
 * database does more harm than the flood it guards against.
 */
export async function hitRateLimit(
  name: RateLimitName,
  subject: string,
): Promise<RateLimitResult> {
  const { limit, windowSeconds } = RATE_LIMITS[name];
  const { data, error } = await adminClient()
    .rpc("hit_rate_limit", {
      arg_bucket: `${name}:${subject}`,
      arg_limit: limit,
      arg_window_seconds: windowSeconds,
    })
    .single<Hit>();

  if (error || !data) {
    console.error("[rate-limit] hit_rate_limit failed, allowing", {
      name,
      error,
    });
    reportError(error ?? new Error("hit_rate_limit returned no row"), {
      where: "rate_limit.fails_open",
    });
    return { allowed: true };
  }

  return data.allowed
    ? { allowed: true }
    : { allowed: false, retryAfterSeconds: data.retry_after_seconds };
}

/**
 * The caller's IP. On Vercel, x-forwarded-for is overwritten with the real
 * client address, so a caller can't spoof it past a limit. Locally neither
 * header exists, and every request shares the "unknown" subject.
 */
export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip") ||
    "unknown";
}

/**
 * An IP as the database stores it: an HMAC keyed with a server secret, so no
 * table holds an address, and a leaked row can't be reversed by hashing all
 * four billion IPv4 addresses.
 *
 * Keyed with SUPABASE_SECRET_KEY, which every server environment already
 * has. Rotating that key only resets the counts.
 */
export function hashIp(ip: string): string {
  const key = process.env.SUPABASE_SECRET_KEY ?? "";
  return createHmac("sha256", key).update(ip).digest("hex");
}

/** The subject for a per-IP limit. */
export function ipSubject(headers: Headers): string {
  return `ip:${hashIp(clientIp(headers))}`;
}

/** The Varis envelope's 429, with Retry-After in seconds. */
export function rateLimitedResponse(
  requestId: string,
  retryAfterSeconds: number,
): Response {
  const response = apiError(
    429,
    "rate_limited",
    `Too many requests. Retry after ${retryAfterSeconds} seconds.`,
    requestId,
  );
  response.headers.set("Retry-After", String(retryAfterSeconds));
  return response;
}
