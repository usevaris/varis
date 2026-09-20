// lib/money.ts
//
// One place that knows the peg. Every conversion between what a developer
// quotes and what the ledger stores goes through here.
//
// Prices are coarse: whole US cents, like every financial API. The ledger is
// fine: credits at $0.0001 each. The 100:1 gap is what lets a 20% platform fee
// on a one cent call come out as an exact integer instead of rounding.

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
