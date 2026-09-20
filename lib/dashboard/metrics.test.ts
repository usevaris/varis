import { describe, expect, it } from "vitest";
import {
  activityWindowStart,
  formatSuccessRate,
  resolveRoles,
  successRate,
} from "@/lib/dashboard/metrics";

describe("resolveRoles", () => {
  it("is consumer only when there are agents but no published services", () => {
    expect(resolveRoles({ agentCount: 2, publishedServiceCount: 0 })).toEqual({
      isConsumer: true,
      isProvider: false,
      isNew: false,
    });
  });

  it("is provider only when there are published services but no agents", () => {
    expect(resolveRoles({ agentCount: 0, publishedServiceCount: 1 })).toEqual({
      isConsumer: false,
      isProvider: true,
      isNew: false,
    });
  });

  it("is both when there are agents and published services", () => {
    expect(resolveRoles({ agentCount: 3, publishedServiceCount: 4 })).toEqual({
      isConsumer: true,
      isProvider: true,
      isNew: false,
    });
  });

  it("is neither for a brand-new owner", () => {
    expect(resolveRoles({ agentCount: 0, publishedServiceCount: 0 })).toEqual({
      isConsumer: false,
      isProvider: false,
      isNew: true,
    });
  });

  it("does not count draft services as provider status", () => {
    // publishedServiceCount is already filtered to status = 'published'; this
    // pins the contract that an unpublished service is not a provider.
    expect(resolveRoles({ agentCount: 0, publishedServiceCount: 0 }).isProvider)
      .toBe(false);
  });
});

describe("successRate", () => {
  it("is null when nothing has completed", () => {
    expect(successRate({ successCount: 0, failedCount: 0 })).toBeNull();
    expect(formatSuccessRate(successRate({ successCount: 0, failedCount: 0 })))
      .toBe("—");
  });

  it("is 100 when every completed call succeeded", () => {
    expect(successRate({ successCount: 7, failedCount: 0 })).toBe(100);
  });

  it("is 0 when every completed call failed", () => {
    expect(successRate({ successCount: 0, failedCount: 5 })).toBe(0);
    expect(formatSuccessRate(0)).toBe("0%");
  });

  it("rounds to a whole percent", () => {
    expect(successRate({ successCount: 2, failedCount: 1 })).toBe(67);
    expect(successRate({ successCount: 1, failedCount: 3 })).toBe(25);
  });

  it("never returns NaN", () => {
    expect(Number.isNaN(successRate({ successCount: 0, failedCount: 0 })))
      .toBe(false);
  });
});

describe("activityWindowStart", () => {
  it("is seven days before now", () => {
    const now = new Date("2026-09-21T12:00:00.000Z");
    expect(activityWindowStart(now)).toBe("2026-09-14T12:00:00.000Z");
  });
});
