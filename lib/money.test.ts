import { describe, expect, it } from "vitest";
import { parseDollarsToCents, topUpAmountError } from "./money";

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
  it("allows $10 to $2,000", () => {
    expect(topUpAmountError(1_000)).toBeNull();
    expect(topUpAmountError(200_000)).toBeNull();
  });

  it("names the limit an amount breaks", () => {
    expect(topUpAmountError(999)).toBe("The minimum top-up is $10.00.");
    expect(topUpAmountError(200_001)).toBe("The maximum top-up is $2,000.00.");
  });

  it("rejects fractions of a cent", () => {
    expect(topUpAmountError(1_000.5)).not.toBeNull();
  });
});
