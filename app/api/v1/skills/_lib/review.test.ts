import { describe, expect, it } from "vitest";
import { usdToMicroUsd } from "./review";

describe("usdToMicroUsd", () => {
  it("reads a decimal dollar amount as millionths of a dollar, exactly", () => {
    expect(usdToMicroUsd("0.42")).toBe(420_000);
    expect(usdToMicroUsd("12")).toBe(12_000_000);
    expect(usdToMicroUsd("0.000001")).toBe(1);
  });

  it("refuses anything but a plain decimal", () => {
    for (const bad of ["-1", "1.0000001", "1e3", "$1", "", "1,000"]) {
      expect(usdToMicroUsd(bad)).toBeNull();
    }
  });
});
