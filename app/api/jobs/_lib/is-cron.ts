import { timingSafeEqual } from "node:crypto";

/**
 * True when the request carries the scheduler's credential: CRON_SECRET as a
 * bearer token, which pg_cron sends through private.call_job (it reads the
 * same value from the cron_secret Vault secret). False for everything when
 * CRON_SECRET is unset.
 */
export function isCron(authorization: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(authorization);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
