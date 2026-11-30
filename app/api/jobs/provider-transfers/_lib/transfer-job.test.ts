import { beforeEach, describe, expect, it, vi } from "vitest";

const run = vi.hoisted(() => vi.fn());
const queue = vi.hoisted(() => vi.fn());

vi.mock("./run-provider-transfers", () => ({ runProviderTransfers: run }));
vi.mock("@/lib/payments/stripe", () => ({ paymentAdapter: () => ({}) }));
vi.mock("@/lib/email/queue", () => ({ queueEmail: queue }));

import { runSummary, runTransferJob } from "./transfer-job";

const clean = {
  runStartedAt: "2026-11-01T06:00:00.000Z",
  cutoff: "2026-10-18T06:00:00.000Z",
  period: "2026-11-01",
  paid: [{ ownerId: "a", payoutId: "p", transferId: "tr_A", amountCents: 3_000 }],
  paidTotalCents: 3_000,
  skipped: [
    { ownerId: "b", reason: "below_minimum", transferableCents: 100 },
    { ownerId: "c", reason: "below_minimum", transferableCents: 200 },
    { ownerId: "d", reason: "not_verified", transferableCents: 9_000 },
  ],
  alreadyDone: [],
  failed: [],
  errors: [],
  insufficientBalance: null,
};

beforeEach(() => {
  process.env.PLATFORM_ALERT_EMAIL = "alerts@test.usevaris.com";
  run.mockReset();
  run.mockResolvedValue(clean);
  queue.mockReset();
  queue.mockResolvedValue({ ok: true, messageId: 1 });
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runTransferJob", () => {
  it("runs the transfers and queues nothing after a clean run", async () => {
    const outcome = await runTransferJob();

    expect(run).toHaveBeenCalledTimes(1);
    expect(outcome.alerted).toBe(false);
    expect(queue).not.toHaveBeenCalled();
  });

  it("queues an alert when the balance couldn't cover the run", async () => {
    run.mockResolvedValue({
      ...clean,
      paid: [],
      paidTotalCents: 0,
      insufficientBalance: { availableCents: 100, requiredCents: 3_000 },
    });

    const outcome = await runTransferJob();

    expect(outcome.alerted).toBe(true);
    expect(queue).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alerts@test.usevaris.com",
        text: expect.stringContaining("Nothing was transferred"),
      }),
    );
  });

  it("reports no alert when PLATFORM_ALERT_EMAIL is unset", async () => {
    delete process.env.PLATFORM_ALERT_EMAIL;
    run.mockResolvedValue({ ...clean, failed: [{ ownerId: "a", reason: "refused" }] });

    const outcome = await runTransferJob();

    expect(outcome.alerted).toBe(false);
    expect(queue).not.toHaveBeenCalled();
  });
});

describe("runSummary", () => {
  it("counts paid owners and groups skipped owners by reason", () => {
    expect(runSummary(clean as Parameters<typeof runSummary>[0])).toMatchObject({
      paidCount: 1,
      paidTotalCents: 3_000,
      skippedByReason: { below_minimum: 2, not_verified: 1 },
    });
  });
});
