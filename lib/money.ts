// lib/money.ts
//
// One place that knows the peg. Every conversion between what a developer
// quotes and what the ledger stores goes through here.
//
// Prices are coarse: whole US cents, like every financial API. The ledger is
// fine: credits at $0.0001 each. The 100:1 gap is what lets the fees come out
// as whole credits: the 10% provider fee is always exact, and the 2.5% buyer
// fee on a one cent call is 2.5 credits, rounded down to 2
// (supabase/schemas/private/helpers/fee.sql).

import {
  CREDITS_PER_USD,
  TOP_UP_MAX_CENTS,
  TOP_UP_MIN_CENTS,
} from "@/lib/constants";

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
 * discount can land between cents, and this would return a fraction.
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
 * INTEGER ARITHMETIC ONLY. Ledger amounts land between cents: the buyer fee
 * on a one cent call is 2 credits, a fiftieth of a cent, so dividing into a float
 * and calling toFixed would round real money away. Both halves here stay
 * exact: `abs % CREDITS_PER_USD` is exact, and the numerator of the division
 * is an exact multiple of CREDITS_PER_USD, so the quotient is exact too.
 *
 * Two decimals normally, four only when the value needs them:
 * 10,000 credits is "$1.00", 15 credits is "$0.0015". Negatives read "-$0.05".
 */
export function formatCredits(credits: number): string {
  const { negative, dollars, fraction } = usdParts(credits);
  return `${negative ? "-" : ""}$${dollars.toLocaleString("en-US")}.${fraction}`;
}

/**
 * Credits as an exact decimal string of US dollars, for an API field: the
 * same digits as formatCredits with no symbol and no grouping. 1,050 credits
 * is "0.1050", 10,000 is "1.00". Never a float, so it parses back exactly.
 */
export function creditsToUsdDecimal(credits: number): string {
  const { negative, dollars, fraction } = usdParts(credits);
  return `${negative ? "-" : ""}${dollars}.${fraction}`;
}

function usdParts(credits: number) {
  const whole = Math.trunc(credits);
  const abs = Math.abs(whole);

  const remainder = abs % CREDITS_PER_USD;
  const dollars = (abs - remainder) / CREDITS_PER_USD;

  // Four digits, so 15 credits reads 0015 and not 15.
  const digits = String(remainder).padStart(4, "0");
  // Sub-cent digits only when there is something in them.
  const fraction = digits.endsWith("00") ? digits.slice(0, 2) : digits;

  return { negative: whole < 0, dollars, fraction };
}

/** Same as formatCredits, with an explicit + on anything that adds credits. */
export function formatSignedCredits(credits: number): string {
  return credits > 0 ? `+${formatCredits(credits)}` : formatCredits(credits);
}

/**
 * A dollar amount someone typed, as whole cents: "25" is 2500, "12.5" is
 * 1250, "$1,000.05" is 100005. Null for anything else, including more than
 * two decimals. Parsed as text, never through a float.
 */
export function parseDollarsToCents(input: string): number | null {
  const match = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(
    input.trim(),
  );
  if (!match) return null;
  const dollars = Number(match[1].replaceAll(",", ""));
  const cents = Number((match[2] ?? "").padEnd(2, "0"));
  const total = dollars * 100 + cents;
  return Number.isSafeInteger(total) ? total : null;
}

/** Why a top-up amount is not allowed, or null when it is. */
export function topUpAmountError(amountCents: number): string | null {
  if (!Number.isInteger(amountCents)) return "Enter an amount in dollars and cents.";
  if (amountCents < TOP_UP_MIN_CENTS) {
    return `The minimum top-up is ${formatCredits(centsToCredits(TOP_UP_MIN_CENTS))}.`;
  }
  if (amountCents > TOP_UP_MAX_CENTS) {
    return `The maximum top-up is ${formatCredits(centsToCredits(TOP_UP_MAX_CENTS))}.`;
  }
  return null;
}

/**
 * The top-up to suggest for an agent that came up short: the shortfall
 * rounded up to whole cents, then held inside the top-up limits. A $0.07
 * shortfall suggests $15, the minimum.
 */
export function suggestedTopUpCents(shortfallCredits: number): number {
  const cents = Math.ceil(Math.max(0, shortfallCredits) / CREDITS_PER_CENT);
  return Math.min(TOP_UP_MAX_CENTS, Math.max(TOP_UP_MIN_CENTS, cents));
}

/** Whole cents as typed dollars, for prefilling a field: 1250 is "12.50". */
export function centsToDollarInput(cents: number): string {
  const whole = Math.trunc(cents);
  return `${Math.trunc(whole / 100)}.${String(whole % 100).padStart(2, "0")}`;
}
