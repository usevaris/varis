// lib/money.ts
//
// One place that knows the peg. Every conversion between what a developer
// quotes and what the ledger stores goes through here.
//
// Prices are coarse: whole US cents, like every financial API. The ledger is
// fine: credits at $0.0001 each. The 100:1 gap is what lets a 20% platform fee
// on a one cent call come out as an exact integer instead of rounding.

import { CREDITS_PER_USD } from "@/lib/constants";

/** One US cent is 100 credits. One credit is $0.0001. */
export const CREDITS_PER_CENT = 100;

/** A developer quotes cents. The ledger stores credits. */
export function centsToCredits(cents: number): number {
  return cents * CREDITS_PER_CENT;
}

/**
 * Credits back to cents, for anything a developer or consumer reads.
 *
 * Exact for any price written by publish_service, which only ever stores
 * multiples of 100. Ledger amounts are NOT safe to pass here: a fee or a
 * discount can land between cents, and this would silently truncate it.
 */
export function creditsToCents(credits: number): number {
  return credits / CREDITS_PER_CENT;
}

export function creditToUsd(credits: number): number {
  return credits / (CREDITS_PER_CENT * 100);
}

/**
 * Credits as US dollars, for anything a user reads.
 *
 * INTEGER ARITHMETIC ONLY. Ledger amounts land between cents — a 20% fee on a
 * five cent call is 100 credits, a tenth of a cent — so dividing into a float
 * and calling toFixed would round real money away. Both halves here stay
 * exact: `abs % CREDITS_PER_USD` is exact, and the numerator of the division
 * is an exact multiple of CREDITS_PER_USD, so the quotient is exact too.
 *
 * Two decimals normally, four only when the value needs them:
 * 10,000 credits is "$1.00", 15 credits is "$0.0015". Negatives read "-$0.05".
 */
export function formatCredits(credits: number): string {
  const whole = Math.trunc(credits);
  const negative = whole < 0;
  const abs = Math.abs(whole);

  const remainder = abs % CREDITS_PER_USD;
  const dollars = (abs - remainder) / CREDITS_PER_USD;

  // Four digits, so 15 credits reads 0015 and not 15.
  const fraction = String(remainder).padStart(4, "0");
  // Sub-cent digits only when there is something in them.
  const shown = fraction.endsWith("00") ? fraction.slice(0, 2) : fraction;

  return `${negative ? "-" : ""}$${dollars.toLocaleString("en-US")}.${shown}`;
}

/** Same as formatCredits, with an explicit + on anything that adds credits. */
export function formatSignedCredits(credits: number): string {
  return credits > 0 ? `+${formatCredits(credits)}` : formatCredits(credits);
}
