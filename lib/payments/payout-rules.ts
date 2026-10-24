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

/**
 * The least one payout takes from earnings, in US cents, before the payout
 * fee. Less rolls over a month.
 */
export const PAYOUT_MINIMUM_CENTS = 5_000;

export const PAYOUT_MINIMUM_CREDITS = centsToCredits(PAYOUT_MINIMUM_CENTS);

// The payout fee: PAYOUT_FEE_FLAT_CENTS plus PAYOUT_FEE_PERCENT of the
// payout, rounded down to the whole credit, taken from the transfer. A $50
// payout is a $3.50 fee and a $46.50 transfer. Stripe moves whole cents, so
// any sub-cent remainder stays in earnings for the next payout. record_payout
// does the arithmetic, so a held payout's fee is fixed when it is recorded.
//
// For comparison, Stripe charges the platform $2 per active account per
// month, plus 0.25% + 25¢ per payout, plus at least 0.25% more for a
// cross-border payout.

/** The fixed part of the payout fee, in US cents. */
export const PAYOUT_FEE_FLAT_CENTS = 300;

export const PAYOUT_FEE_FLAT_CREDITS = centsToCredits(PAYOUT_FEE_FLAT_CENTS);

/** The percentage part of the payout fee: 1 is 1%. */
export const PAYOUT_FEE_PERCENT = 1;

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
