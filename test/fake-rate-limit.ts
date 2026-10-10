// A stand-in for hitRateLimit in route tests. The counter itself is covered by
// supabase/tests/rate_limit_test.sql; these prove each route counts the right
// subject and answers 429 when told to.
//
//   vi.mock("@/lib/rate-limit", async (importOriginal) => ({
//     ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
//     hitRateLimit: (await import("@/test/fake-rate-limit")).fakeHitRateLimit,
//   }));

import type { RateLimitName, RateLimitResult } from "@/lib/rate-limit";

export const rateLimit = {
  /** Set false to answer the next hits as over the limit. */
  allowed: true,
  retryAfterSeconds: 30,
  calls: [] as { name: RateLimitName; subject: string }[],
};

export function resetRateLimit() {
  rateLimit.allowed = true;
  rateLimit.retryAfterSeconds = 30;
  rateLimit.calls = [];
}

export async function fakeHitRateLimit(
  name: RateLimitName,
  subject: string,
): Promise<RateLimitResult> {
  rateLimit.calls.push({ name, subject });
  return rateLimit.allowed
    ? { allowed: true }
    : { allowed: false, retryAfterSeconds: rateLimit.retryAfterSeconds };
}
