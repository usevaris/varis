import { describe, expect, it } from "vitest";
import {
  isPayoutCountry,
  PAYOUT_COUNTRIES,
  PAYOUT_COUNTRY_OPTIONS,
} from "./payout-countries";

describe("payout countries", () => {
  it("covers the US, UK, Canada, Switzerland, and the EEA", () => {
    // EU 27, plus Liechtenstein and Norway, plus the four.
    expect(Object.keys(PAYOUT_COUNTRIES)).toHaveLength(33);
    for (const code of ["US", "GB", "CA", "CH", "DE", "NO", "LI"]) {
      expect(isPayoutCountry(code)).toBe(true);
    }
  });

  it("rejects countries Stripe can't pay out to", () => {
    for (const code of ["NG", "IN", "BR", "IS", "AU"]) {
      expect(isPayoutCountry(code)).toBe(false);
    }
  });

  it("takes only uppercase codes, and nothing inherited", () => {
    expect(isPayoutCountry("us")).toBe(false);
    expect(isPayoutCountry("toString")).toBe(false);
    expect(isPayoutCountry("")).toBe(false);
  });

  it("lists the options in name order", () => {
    const names = PAYOUT_COUNTRY_OPTIONS.map((option) => option.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });
});
