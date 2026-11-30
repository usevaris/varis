import { beforeEach, describe, expect, it, vi } from "vitest";

const reconcile = vi.hoisted(() => vi.fn());
const queue = vi.hoisted(() => vi.fn());

vi.mock("./reconcile-top-ups", () => ({ reconcileTopUps: reconcile }));
vi.mock("@/lib/payments/stripe", () => ({ paymentAdapter: () => ({}) }));
vi.mock("@/lib/email/queue", () => ({ queueEmail: queue }));

import { runReconcileJob } from "./reconcile-job";

const quiet = {
  stripeBalanceCents: 0,
  position: {
    customer_credits: 0,
    provider_earnings_credits: 0,
    liabilities_credits: 0,
    equity_credits: 100,
    fees_earned_credits: 0,
    withdrawn_credits: 0,
    withdrawable_credits: 0,
  },
  flagged: [],
  uncredited: [],
  credited: [],
};

beforeEach(() => {
  process.env.PLATFORM_ALERT_EMAIL = "alerts@test.usevaris.com";
  reconcile.mockReset();
  reconcile.mockResolvedValue(quiet);
  queue.mockReset();
  queue.mockResolvedValue({ ok: true, messageId: 1 });
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runReconcileJob", () => {
  it("queues nothing on a quiet day", async () => {
    const outcome = await runReconcileJob();

    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(outcome.alerted).toBe(false);
    expect(queue).not.toHaveBeenCalled();
  });

  it("queues an alert when equity is below zero, keyed to the day", async () => {
    reconcile.mockResolvedValue({ ...quiet, position: { ...quiet.position, equity_credits: -5 } });

    const outcome = await runReconcileJob();

    expect(outcome.alerted).toBe(true);
    expect(queue).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alerts@test.usevaris.com",
        idempotencyKey: expect.stringMatching(/^reconcile-topups-\d{4}-\d{2}-\d{2}$/),
      }),
    );
  });
});
