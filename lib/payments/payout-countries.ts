// Where Varis can pay providers.
//
// Stripe's self-serve cross-border payouts reach connected accounts in the
// US, UK, EEA, Canada, and Switzerland from a US platform, and nowhere else
// (docs.stripe.com/connect/cross-border-payouts, checked 2026-10-05). The
// EEA is the EU plus Liechtenstein and Norway; Iceland is left out because
// Stripe does not offer accounts there.
//
// A provider anywhere else still publishes and earns. Their earnings accrue,
// and the earnings page says payouts in their country come later. Paying
// them is post-MVP (.docs/post-mvp.md).

/** ISO 3166-1 alpha-2 code to English name, sorted by name. */
export const PAYOUT_COUNTRIES = {
  AT: "Austria",
  BE: "Belgium",
  BG: "Bulgaria",
  CA: "Canada",
  HR: "Croatia",
  CY: "Cyprus",
  CZ: "Czech Republic",
  DK: "Denmark",
  EE: "Estonia",
  FI: "Finland",
  FR: "France",
  DE: "Germany",
  GR: "Greece",
  HU: "Hungary",
  IE: "Ireland",
  IT: "Italy",
  LV: "Latvia",
  LI: "Liechtenstein",
  LT: "Lithuania",
  LU: "Luxembourg",
  MT: "Malta",
  NL: "Netherlands",
  NO: "Norway",
  PL: "Poland",
  PT: "Portugal",
  RO: "Romania",
  SK: "Slovakia",
  SI: "Slovenia",
  ES: "Spain",
  SE: "Sweden",
  CH: "Switzerland",
  GB: "United Kingdom",
  US: "United States",
} as const;

export type PayoutCountry = keyof typeof PAYOUT_COUNTRIES;

/** The supported countries as picker options, in name order. */
export const PAYOUT_COUNTRY_OPTIONS = Object.entries(PAYOUT_COUNTRIES).map(
  ([code, name]) => ({ code: code as PayoutCountry, name }),
);

/** True when Varis can pay a provider in this country, by uppercase code. */
export function isPayoutCountry(code: string): code is PayoutCountry {
  return Object.hasOwn(PAYOUT_COUNTRIES, code);
}
