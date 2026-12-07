import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  PAYOUT_FEE_FLAT_CREDITS,
  PAYOUT_FEE_PERCENT,
  PAYOUT_MINIMUM_CREDITS,
  PAYOUT_RUN_SCHEDULE,
  payoutCutoff,
  payoutFeeText,
  payoutPeriod,
} from "./payout-rules";

describe("payout rules", () => {
  it("pg_cron runs the transfer job on the schedule the rules state", () => {
    const cronJobs = readFileSync(
      fileURLToPath(
        new URL("../../supabase/schemas/public/configs/002_cron_jobs.sql", import.meta.url),
      ),
      "utf8",
    );
    // cron.schedule_in_database('provider-transfers', '<schedule>', ...)
    const schedule = /'provider-transfers',\s*'([^']+)'/.exec(cronJobs)?.[1];

    expect(PAYOUT_RUN_SCHEDULE).toBe("0 6 1 * *");
    expect(schedule).toBe(PAYOUT_RUN_SCHEDULE);
  });

  it("the $25 minimum is 250,000 credits", () => {
    expect(PAYOUT_MINIMUM_CREDITS).toBe(250_000);
  });

  it("the payout fee is $3 flat, and never swallows a minimum payout", () => {
    expect(PAYOUT_FEE_FLAT_CREDITS).toBe(30_000);
    expect(PAYOUT_FEE_PERCENT).toBe(0);
    // record_payout raises on a fee at or above the payout.
    const feeOnMinimum = PAYOUT_FEE_FLAT_CREDITS +
      PAYOUT_MINIMUM_CREDITS * PAYOUT_FEE_PERCENT / 100;
    expect(feeOnMinimum).toBeLessThan(PAYOUT_MINIMUM_CREDITS);
  });

  it("states the fee as a provider reads it", () => {
    expect(payoutFeeText()).toBe("$3.00");
  });

  it("cuts off 14 days before the run", () => {
    expect(payoutCutoff(new Date("2026-11-01T06:00:00Z")).toISOString())
      .toBe("2026-10-18T06:00:00.000Z");
  });

  it("names the run's month by its first day, in UTC", () => {
    expect(payoutPeriod(new Date("2026-11-01T06:00:00Z"))).toBe("2026-11-01");
    expect(payoutPeriod(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12-01");
  });
});
