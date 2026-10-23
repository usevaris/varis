import { describe, expect, it } from "vitest";
import {
  barWidthPercent,
  INDEPENDENT_SERVICES_TARGET,
  OUTSIDE_SPENDERS_TARGET,
  proofPointProgress,
  SELF_SERVE_PUBLISHES_TARGET,
} from "@/lib/admin/metrics";

describe("proof-point targets", () => {
  it("match .docs/project.md", () => {
    expect(OUTSIDE_SPENDERS_TARGET).toBe(1);
    expect(INDEPENDENT_SERVICES_TARGET).toBe(5);
    expect(SELF_SERVE_PUBLISHES_TARGET).toBe(1);
  });
});

describe("proofPointProgress", () => {
  it("is not met below the target", () => {
    expect(proofPointProgress(4, 5)).toEqual({ value: 4, target: 5, met: false });
  });

  it("is met at the target", () => {
    expect(proofPointProgress(5, 5)).toEqual({ value: 5, target: 5, met: true });
  });

  it("is met above the target", () => {
    expect(proofPointProgress(7, 5).met).toBe(true);
  });

  it("is not met at zero", () => {
    expect(proofPointProgress(0, 1)).toEqual({ value: 0, target: 1, met: false });
  });

  it("is met at once when the target is zero", () => {
    expect(proofPointProgress(0, 0).met).toBe(true);
  });
});

describe("barWidthPercent", () => {
  it("is 0 when the largest value is 0", () => {
    expect(barWidthPercent(0, 0)).toBe(0);
    expect(barWidthPercent(5, 0)).toBe(0);
  });

  it("is 0 for a zero value", () => {
    expect(barWidthPercent(0, 10)).toBe(0);
  });

  it("is 100 for the largest value", () => {
    expect(barWidthPercent(10, 10)).toBe(100);
  });

  it("is a whole number", () => {
    expect(barWidthPercent(1, 3)).toBe(33);
    expect(barWidthPercent(2, 3)).toBe(67);
    expect(Number.isInteger(barWidthPercent(1, 7))).toBe(true);
  });

  it("stays between 0 and 100", () => {
    expect(barWidthPercent(20, 10)).toBe(100);
    expect(barWidthPercent(-3, 10)).toBe(0);
  });
});
