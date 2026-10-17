import { timingSafeEqual } from "node:crypto";

/**
 * True when the request carries Vercel's cron credential: CRON_SECRET as a
 * bearer token. False for everything when CRON_SECRET is unset.
 */
export function isCron(authorization: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(authorization);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
