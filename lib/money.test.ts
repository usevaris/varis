import { describe, expect, it } from "vitest";
import {
  centsToDollarInput,
  creditsToUsdDecimal,
  formatCredits,
  parseDollarsToCents,
  suggestedTopUpCents,
  topUpAmountError,
} from "./money";

describe("parseDollarsToCents", () => {
  it.each([
    ["25", 2_500],
    ["12.5", 1_250],
    ["12.50", 1_250],
    ["$10", 1_000],
    ["$ 1,000.05", 100_005],
    [" 2000 ", 200_000],
  ])("reads %j as %i cents", (input, cents) => {
    expect(parseDollarsToCents(input)).toBe(cents);
  });

  it.each(["", "abc", "10.001", "-10", "1,00", "10.", ".5", "1e3"])(
    "rejects %j",
    (input) => {
      expect(parseDollarsToCents(input)).toBeNull();
    },
  );
});

describe("topUpAmountError", () => {
  it("allows $15 to $2,000", () => {
    expect(topUpAmountError(1_500)).toBeNull();
    expect(topUpAmountError(200_000)).toBeNull();
  });

  it("names the limit an amount breaks", () => {
    expect(topUpAmountError(1_499)).toBe("The minimum top-up is $15.00.");
    expect(topUpAmountError(200_001)).toBe("The maximum top-up is $2,000.00.");
  });

  it("rejects fractions of a cent", () => {
    expect(topUpAmountError(1_500.5)).not.toBeNull();
  });
});

describe("suggestedTopUpCents", () => {
  it.each([
    [0, 1_500],
    [700, 1_500],
    [123_456, 1_500],
    [223_456, 2_235],
    [5_000_000, 50_000],
    [999_999_999, 200_000],
  ])("suggests %i credits short as %i cents", (credits, cents) => {
    expect(suggestedTopUpCents(credits)).toBe(cents);
  });
});

describe("centsToDollarInput", () => {
  it.each([[1_000, "10.00"], [1_235, "12.35"], [200_000, "2000.00"]])(
    "writes %i cents as %j",
    (cents, text) => {
      expect(centsToDollarInput(cents)).toBe(text);
      expect(parseDollarsToCents(text)).toBe(cents);
    },
  );
});

describe("formatCredits and creditsToUsdDecimal", () => {
  it.each([
    [1_050, "$0.1050", "0.1050"],
    [10_000, "$1.00", "1.00"],
    [105, "$0.0105", "0.0105"],
    [15, "$0.0015", "0.0015"],
    [12_345_600, "$1,234.56", "1234.56"],
    [-500, "-$0.05", "-0.05"],
  ])("%i credits read %s, and %s in an API field", (credits, shown, decimal) => {
    expect(formatCredits(credits)).toBe(shown);
    expect(creditsToUsdDecimal(credits)).toBe(decimal);
  });
});
