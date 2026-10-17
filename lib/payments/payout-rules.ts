// When and how much Varis pays providers. The one place these numbers live:
// the transfer job, the earnings panel, and the SQL functions (as arguments)
// all read them from here.
//
// Once a month, on PAYOUT_RUN_DAY at PAYOUT_RUN_HOUR_UTC, each eligible
// owner's earnings older than PAYOUT_HOLD_DAYS move to their connected
// account in one transfer, if they come to at least PAYOUT_MINIMUM_CENTS.
// Stripe then pays the account out to the bank daily. vercel.json carries
// the same schedule, and payout-rules.test.ts checks they agree.

import { centsToCredits } from "@/lib/money";

/** Days an earning waits after it settles: the buffer against chargebacks. */
export const PAYOUT_HOLD_DAYS = 14;

/** The least one transfer moves, in US cents. Less rolls over a month. */
export const PAYOUT_MINIMUM_CENTS = 2_500;

export const PAYOUT_MINIMUM_CREDITS = centsToCredits(PAYOUT_MINIMUM_CENTS);

/** Day of the month the transfer job runs, in UTC. */
export const PAYOUT_RUN_DAY = 1;

/** Hour of that day the transfer job runs, in UTC. */
export const PAYOUT_RUN_HOUR_UTC = 6;

/** The cron expression for vercel.json. */
export const PAYOUT_RUN_SCHEDULE =
  `0 ${PAYOUT_RUN_HOUR_UTC} ${PAYOUT_RUN_DAY} * *`;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Earnings settled at or before this moment are old enough to transfer. */
export function payoutCutoff(runStartedAt: Date): Date {
  return new Date(runStartedAt.getTime() - (PAYOUT_HOLD_DAYS * DAY_MS));
}

/**
 * The month a run pays, as its first day (YYYY-MM-01, UTC), for
 * record_payout and the payout:<owner_id>:<YYYY-MM> key.
 */
export function payoutPeriod(runStartedAt: Date): string {
  const year = runStartedAt.getUTCFullYear();
  const month = String(runStartedAt.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}-01`;
}

/** The next scheduled run strictly after `now`. */
export function nextPayoutRun(now: Date): Date {
  const thisMonth = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    PAYOUT_RUN_DAY,
    PAYOUT_RUN_HOUR_UTC,
  ));
  if (thisMonth.getTime() > now.getTime()) return thisMonth;
  return new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth() + 1,
    PAYOUT_RUN_DAY,
    PAYOUT_RUN_HOUR_UTC,
  ));
}
