import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PaymentAdapter, TopUpPayment } from "@/lib/payments/adapter";

type Row = { id: string; owner_id: string; credits: number; external_reference: string };

const db = vi.hoisted(() => ({
  rows: [] as { id: string; owner_id: string; credits: number; external_reference: string }[],
  credited: [] as Record<string, unknown>[],
  position: {} as Record<string, number>,
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          in: async (_column: string, ids: string[]) => ({
            data: db.rows
              .filter((r) => ids.includes(r.external_reference))
              .map((r) => ({ external_reference: r.external_reference })),
            error: null,
          }),
          gte: async () => ({ data: db.rows, error: null }),
        }),
      }),
    }),
    rpc: (name: string, args: Record<string, unknown>) => ({
      single: async () => {
        if (name === "credit_topup") {
          db.credited.push(args);
          return {
            data: { transaction_id: `var_trxn_${args.arg_external_reference}`, credited: true },
            error: null,
          };
        }
        if (name === "platform_position") return { data: db.position, error: null };
        throw new Error(`unexpected rpc ${name}`);
      },
    }),
  }),
}));

import { reconcileTopUps } from "./reconcile-top-ups";
import { needsAttention, reconciliationAlertEmail } from "./alert-email";

const OWNER = "var_ownr_00000000000001";

function payment(id: string, credits = 500_000): TopUpPayment {
  return { paymentId: id, ownerId: OWNER, credits, amountReceivedCents: credits / 100 };
}

function row(reference: string, credits = 500_000): Row {
  return { id: `var_trxn_${reference}`, owner_id: OWNER, credits, external_reference: reference };
}

function adapter(
  payments: TopUpPayment[],
  older: Record<string, TopUpPayment> = {},
): PaymentAdapter {
  return {
    listSucceededTopUps: vi.fn(async () => payments),
    findTopUpPayment: vi.fn(async (id: string) => older[id] ?? null),
    platformBalanceCents: vi.fn(async () => 100_000),
  } as unknown as PaymentAdapter;
}

// In credits, as platform_position returns them.
const healthy = {
  customer_credits: 5_000_000,
  provider_earnings_credits: 1_000_000,
  liabilities_credits: 6_000_000,
  equity_credits: 4_000_000,
  fees_earned_credits: 250_000,
  withdrawn_credits: 0,
  withdrawable_credits: 250_000,
};

beforeEach(() => {
  db.rows = [];
  db.credited = [];
  db.position = { ...healthy };
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("reconcileTopUps", () => {
  it("credits a payment whose webhook never arrived", async () => {
    db.rows = [row("pi_seen")];

    const report = await reconcileTopUps(adapter([payment("pi_seen"), payment("pi_missed")]));

    expect(db.credited).toEqual([{
      arg_owner_id: OWNER,
      arg_credits: 500_000,
      arg_external_reference: "pi_missed",
    }]);
    expect(report.credited).toEqual([
      { paymentId: "pi_missed", ownerId: OWNER, credits: 500_000 },
    ]);
    expect(needsAttention(report)).toBe(false);
  });

  it("flags a top-up row with no payment behind it", async () => {
    db.rows = [row("pi_fake")];

    const report = await reconcileTopUps(adapter([]));

    expect(report.flagged).toEqual([{
      transactionId: "var_trxn_pi_fake",
      ownerId: OWNER,
      credits: 500_000,
      externalReference: "pi_fake",
      reason: "no succeeded top-up payment has this reference",
    }]);
    expect(needsAttention(report)).toBe(true);
  });

  it("accepts a row whose payment was made just before the window", async () => {
    db.rows = [row("pi_older")];

    const report = await reconcileTopUps(
      adapter([], { pi_older: payment("pi_older") }),
    );

    expect(report.flagged).toEqual([]);
  });

  it("flags a row whose payment was for a different amount", async () => {
    db.rows = [row("pi_seen", 900_000)];

    const report = await reconcileTopUps(adapter([payment("pi_seen", 500_000)]));

    expect(report.flagged).toHaveLength(1);
    expect(report.flagged[0].reason).toMatch(/another owner or amount/);
  });

  it("alerts when liabilities exceed the balance, stating what is withdrawable", async () => {
    db.position = { ...healthy, equity_credits: -1_234_500, withdrawable_credits: 0 };

    const report = await reconcileTopUps(adapter([]));
    const email = reconciliationAlertEmail(report, "me@example.com", "2026-10-05");

    expect(needsAttention(report)).toBe(true);
    expect(email.text).toContain("Equity is -$123.45");
    expect(email.text).toContain("Withdrawable today: $0.00");
    expect(email.idempotencyKey).toBe("reconcile-topups-2026-10-05");
  });
});
