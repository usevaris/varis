import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PaymentAdapter, TransferResult } from "@/lib/payments/adapter";

// The job against an in-memory ledger that keeps the SQL functions'
// contracts: record_payout is idempotent per owner and month, refuses below
// the minimum, and returns the transfer with the payout fee taken; a held or
// settled payout covers its owner's earnings, and a failed one returns them.

type Payout = {
  payout_id: string;
  owner_id: string;
  payout_credits: number;
  payout_key: string;
  payout_period: string;
  stripe_account_id: string | null;
  payout_status: "hold" | "settled" | "failed";
  transfer_id: string | null;
};

const db = vi.hoisted(() => ({
  candidates: [] as {
    owner_id: string;
    transferable_credits: number;
    stripe_account_id: string | null;
    payouts_status: string;
    payout_country: string | null;
  }[],
  payouts: [] as Payout[],
  calls: [] as { name: string; args: Record<string, unknown> }[],
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: async (name: string, args: Record<string, unknown> = {}) => {
      db.calls.push({ name, args });
      const covered = (owner: string) =>
        db.payouts.some((p) => p.owner_id === owner && p.payout_status !== "failed");

      switch (name) {
        case "held_payouts":
          return { data: db.payouts.filter((p) => p.payout_status === "hold"), error: null };
        case "transferable_earnings":
          return { data: db.candidates.filter((c) => !covered(c.owner_id)), error: null };
        case "record_payout": {
          const owner = args.arg_owner_id as string;
          const key = `payout:${owner}:${(args.arg_period as string).slice(0, 7)}`;
          const existing = db.payouts.find((p) => p.payout_key === key);
          if (existing) return { data: [{ ...existing, created: false }], error: null };
          const candidate = db.candidates.find((c) => c.owner_id === owner)!;
          if (candidate.transferable_credits < (args.arg_minimum_credits as number)) {
            return { data: [], error: null };
          }
          // record_payout's fee: flat, plus the percentage rounded down to
          // the credit. The transfer rounds down to the cent.
          const gross = candidate.transferable_credits;
          const fee = (args.arg_fee_flat_credits as number) +
            Math.floor(gross * (args.arg_fee_percent as number) / 100);
          const transfer = Math.floor((gross - fee) / 100) * 100;
          const payout: Payout = {
            payout_id: `var_trxn_${owner}`,
            owner_id: owner,
            payout_credits: transfer,
            payout_key: key,
            payout_period: args.arg_period as string,
            stripe_account_id: candidate.stripe_account_id,
            payout_status: "hold",
            transfer_id: null,
          };
          db.payouts.push(payout);
          return { data: [{ ...payout, created: true }], error: null };
        }
        case "settle_payout": {
          const payout = db.payouts.find((p) => p.payout_id === args.arg_payout_id)!;
          payout.payout_status = "settled";
          payout.transfer_id = args.arg_transfer_id as string;
          return { data: true, error: null };
        }
        case "fail_payout": {
          const payout = db.payouts.find((p) => p.payout_id === args.arg_payout_id)!;
          payout.payout_status = "failed";
          return { data: true, error: null };
        }
        default:
          throw new Error(`unexpected rpc ${name}`);
      }
    },
  }),
}));

import { runProviderTransfers } from "./run-provider-transfers";

const RUN = new Date("2026-11-01T06:00:00Z");

function candidate(
  owner: string,
  credits: number,
  overrides: Partial<(typeof db.candidates)[number]> = {},
) {
  return {
    owner_id: owner,
    transferable_credits: credits,
    stripe_account_id: `acct_${owner}`,
    payouts_status: "verified",
    payout_country: "US",
    ...overrides,
  };
}

function adapter(
  transfer: (args: { idempotencyKey: string; amountCents: number }) => Promise<TransferResult> =
    async ({ idempotencyKey }) => ({ status: "transferred", transferId: `tr_${idempotencyKey.length}` }),
  availableCents = 1_000_000,
) {
  return {
    platformAvailableBalanceCents: vi.fn(async () => availableCents),
    createTransfer: vi.fn(transfer),
  } as unknown as PaymentAdapter & {
    createTransfer: ReturnType<typeof vi.fn>;
    platformAvailableBalanceCents: ReturnType<typeof vi.fn>;
  };
}

beforeEach(() => {
  db.candidates = [];
  db.payouts = [];
  db.calls = [];
});

describe("runProviderTransfers", () => {
  it("fixes the cutoff 14 days back and the period to this month", async () => {
    const report = await runProviderTransfers(adapter(), RUN);

    expect(report.cutoff).toBe("2026-10-18T06:00:00.000Z");
    expect(report.period).toBe("2026-11-01");
    expect(db.calls.find((c) => c.name === "transferable_earnings")?.args)
      .toEqual({ arg_cutoff: "2026-10-18T06:00:00.000Z" });
  });

  it("pays every eligible owner and states why each other owner is skipped", async () => {
    db.candidates = [
      candidate("paid", 600_000),
      candidate("small", 499_900),
      candidate("pending", 500_000, { payouts_status: "pending" }),
      candidate("restricted", 500_000, { payouts_status: "restricted" }),
      candidate("nowhere", 500_000, { stripe_account_id: null, payouts_status: "not_started" }),
      candidate("abroad", 500_000, { payout_country: "NG" }),
      candidate("unread", 500_000, { payout_country: null }),
    ];
    const stripe = adapter();

    const report = await runProviderTransfers(stripe, RUN);

    expect(report.paid).toEqual([
      expect.objectContaining({ ownerId: "paid", amountCents: 5_640 }),
    ]);
    expect(report.paidTotalCents).toBe(5_640);
    expect(report.skipped.map((s) => [s.ownerId, s.reason])).toEqual([
      ["small", "below_minimum"],
      ["pending", "not_verified"],
      ["restricted", "not_verified"],
      ["nowhere", "no_account"],
      ["abroad", "unsupported_region"],
      ["unread", "unsupported_region"],
    ]);
    expect(stripe.createTransfer).toHaveBeenCalledWith({
      accountId: "acct_paid",
      amountCents: 5_640,
      idempotencyKey: "payout:paid:2026-11",
      ownerId: "paid",
    });
  });

  it("transfers a $50 payout as $46.50, with the fee from payout-rules.ts", async () => {
    db.candidates = [candidate("paid", 500_000)];
    const stripe = adapter();

    await runProviderTransfers(stripe, RUN);

    expect(db.calls.find((c) => c.name === "record_payout")?.args).toMatchObject({
      arg_fee_flat_credits: 30_000,
      arg_fee_percent: 1,
    });
    expect(stripe.createTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 4_650 }),
    );
  });

  it("records the payout on hold before calling Stripe", async () => {
    db.candidates = [candidate("paid", 600_000)];
    let statusDuringTransfer: string | undefined;

    await runProviderTransfers(
      adapter(async () => {
        statusDuringTransfer = db.payouts[0]?.payout_status;
        return { status: "transferred", transferId: "tr_One" };
      }),
      RUN,
    );

    expect(statusDuringTransfer).toBe("hold");
    expect(db.payouts[0]).toMatchObject({ payout_status: "settled", transfer_id: "tr_One" });
  });

  it("moves nothing when the available balance can't cover the run", async () => {
    db.candidates = [candidate("one", 600_000), candidate("two", 600_000)];
    const stripe = adapter(undefined, 11_999);

    const report = await runProviderTransfers(stripe, RUN);

    expect(report.insufficientBalance).toEqual({ availableCents: 11_999, requiredCents: 12_000 });
    expect(stripe.createTransfer).not.toHaveBeenCalled();
    expect(db.calls.some((c) => c.name === "record_payout")).toBe(false);
  });

  it("pays nothing new when rerun the same day", async () => {
    db.candidates = [candidate("paid", 600_000)];
    const stripe = adapter();

    await runProviderTransfers(stripe, RUN);
    const again = await runProviderTransfers(stripe, new Date("2026-11-01T09:00:00Z"));

    expect(stripe.createTransfer).toHaveBeenCalledTimes(1);
    expect(again.paid).toEqual([]);
    expect(db.payouts).toHaveLength(1);
  });

  it("retries a payout left held by a crash, with the same key", async () => {
    db.candidates = [candidate("paid", 600_000)];
    const crashing = adapter(async () => {
      throw new Error("socket hang up");
    });

    const first = await runProviderTransfers(crashing, RUN);
    expect(first.errors).toEqual([
      { ownerId: "paid", payoutId: null, message: "socket hang up" },
    ]);
    expect(db.payouts[0].payout_status).toBe("hold");

    const healthy = adapter();
    const second = await runProviderTransfers(healthy, new Date("2026-11-01T09:00:00Z"));

    expect(healthy.createTransfer).toHaveBeenCalledTimes(1);
    expect(healthy.createTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: "payout:paid:2026-11", amountCents: 5_640 }),
    );
    expect(second.paid).toHaveLength(1);
    expect(db.payouts[0].payout_status).toBe("settled");
  });

  it("fails a refused transfer and leaves it for next month", async () => {
    db.candidates = [candidate("paid", 600_000)];
    const refusing = adapter(async () => ({ status: "failed", reason: "balance_insufficient" }));

    const first = await runProviderTransfers(refusing, RUN);
    expect(first.failed).toEqual([
      { ownerId: "paid", payoutId: "var_trxn_paid", reason: "balance_insufficient" },
    ]);

    const rerun = await runProviderTransfers(adapter(), new Date("2026-11-01T09:00:00Z"));
    expect(rerun.alreadyDone).toEqual([
      { ownerId: "paid", payoutId: "var_trxn_paid", status: "failed" },
    ]);
    expect(rerun.paid).toEqual([]);
  });

  it("keeps paying other owners after one owner's error", async () => {
    db.candidates = [candidate("broken", 600_000), candidate("fine", 600_000)];

    const report = await runProviderTransfers(
      adapter(async ({ idempotencyKey }) => {
        if (idempotencyKey.includes("broken")) throw new Error("timeout");
        return { status: "transferred", transferId: "tr_Fine" };
      }),
      RUN,
    );

    expect(report.errors.map((e) => e.ownerId)).toEqual(["broken"]);
    expect(report.paid.map((p) => p.ownerId)).toEqual(["fine"]);
  });
});
