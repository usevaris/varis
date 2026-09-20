import { describe, expect, it } from "vitest";
import { formatCredits, formatSignedCredits } from "@/lib/money";

describe("formatCredits", () => {
  it("renders zero with two decimals", () => {
    expect(formatCredits(0)).toBe("$0.00");
  });

  it("renders whole dollars with two decimals", () => {
    expect(formatCredits(10_000)).toBe("$1.00");
    expect(formatCredits(50_000)).toBe("$5.00");
  });

  it("renders cents with two decimals", () => {
    expect(formatCredits(500)).toBe("$0.05");
    expect(formatCredits(12_345_600)).toBe("$1,234.56");
  });

  it("renders sub-cent values with four decimals", () => {
    expect(formatCredits(15)).toBe("$0.0015");
    expect(formatCredits(1)).toBe("$0.0001");
    // A fee that lands between cents must not be truncated to $0.05.
    expect(formatCredits(510)).toBe("$0.0510");
  });

  it("puts the sign before the dollar mark", () => {
    expect(formatCredits(-500)).toBe("-$0.05");
    expect(formatCredits(-10_000)).toBe("-$1.00");
    expect(formatCredits(-15)).toBe("-$0.0015");
  });

  it("separates thousands in the dollar part", () => {
    expect(formatCredits(1_234_567_890)).toBe("$123,456.7890");
    expect(formatCredits(100_000_000_000)).toBe("$10,000,000.00");
  });

  it("signs credits that come in", () => {
    expect(formatSignedCredits(10_000)).toBe("+$1.00");
    expect(formatSignedCredits(-10_000)).toBe("-$1.00");
    expect(formatSignedCredits(0)).toBe("$0.00");
  });
});
