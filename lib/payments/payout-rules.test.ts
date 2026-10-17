import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  nextPayoutRun,
  PAYOUT_MINIMUM_CREDITS,
  PAYOUT_RUN_SCHEDULE,
  payoutCutoff,
  payoutPeriod,
} from "./payout-rules";

describe("payout rules", () => {
  it("vercel.json runs the transfer job on the schedule the rules state", () => {
    const vercel = JSON.parse(
      readFileSync(fileURLToPath(new URL("../../vercel.json", import.meta.url)), "utf8"),
    ) as { crons: { path: string; schedule: string }[] };
    const job = vercel.crons.find((c) => c.path === "/api/jobs/provider-transfers");

    expect(PAYOUT_RUN_SCHEDULE).toBe("0 6 1 * *");
    expect(job?.schedule).toBe(PAYOUT_RUN_SCHEDULE);
  });

  it("the $25 minimum is 250,000 credits", () => {
    expect(PAYOUT_MINIMUM_CREDITS).toBe(250_000);
  });

  it("cuts off 14 days before the run", () => {
    expect(payoutCutoff(new Date("2026-11-01T06:00:00Z")).toISOString())
      .toBe("2026-10-18T06:00:00.000Z");
  });

  it("names the run's month by its first day, in UTC", () => {
    expect(payoutPeriod(new Date("2026-11-01T06:00:00Z"))).toBe("2026-11-01");
    expect(payoutPeriod(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12-01");
  });

  it("finds the next run", () => {
    expect(nextPayoutRun(new Date("2026-10-17T12:00:00Z")).toISOString())
      .toBe("2026-11-01T06:00:00.000Z");
    expect(nextPayoutRun(new Date("2026-11-01T05:59:00Z")).toISOString())
      .toBe("2026-11-01T06:00:00.000Z");
    expect(nextPayoutRun(new Date("2026-11-01T06:00:00Z")).toISOString())
      .toBe("2026-12-01T06:00:00.000Z");
    expect(nextPayoutRun(new Date("2026-12-15T00:00:00Z")).toISOString())
      .toBe("2027-01-01T06:00:00.000Z");
  });
});
