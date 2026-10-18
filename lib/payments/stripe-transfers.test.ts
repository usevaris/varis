import Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import { createStripePaymentAdapter } from "./stripe";

// Transfers and the payout schedule (Phase T), against a fake Stripe client:
// only the calls these two methods make exist on it.

const KEY = "payout:var_ownr_00000000000001:2026-11";
const ARGS = {
  accountId: "acct_Provider",
  amountCents: 2_500,
  idempotencyKey: KEY,
  ownerId: "var_ownr_00000000000001",
};

function fakeStripe(
  options: {
    earlier?: Array<{ id: string; amount: number; currency: string }>;
    create?: () => Promise<unknown>;
  } = {},
) {
  const client = {
    transfers: {
      list: vi.fn(async () => ({ data: options.earlier ?? [] })),
      create: vi.fn(options.create ?? (async () => ({ id: "tr_New" }))),
    },
    balanceSettings: { update: vi.fn(async () => ({})) },
    v2: {
      core: {
        accounts: {
          retrieve: vi.fn(async () => ({
            identity: { country: "gb" },
            configuration: {
              recipient: {
                capabilities: {
                  stripe_balance: { stripe_transfers: { status: "active", status_details: [] } },
                },
              },
            },
          })),
        },
      },
    },
    balance: {
      retrieve: vi.fn(async () => ({
        available: [{ amount: 7_000, currency: "usd" }, { amount: 50, currency: "eur" }],
        pending: [{ amount: 9_000, currency: "usd" }],
      })),
    },
  };
  return {
    client,
    adapter: createStripePaymentAdapter(client as unknown as Stripe, "whsec", "whsec"),
  };
}

describe("createTransfer", () => {
  it("transfers in US cents, keyed and grouped by the payout key", async () => {
    const { client, adapter } = fakeStripe();

    await expect(adapter.createTransfer(ARGS)).resolves.toEqual({
      status: "transferred",
      transferId: "tr_New",
    });
    expect(client.transfers.create).toHaveBeenCalledWith(
      {
        amount: 2_500,
        currency: "usd",
        destination: "acct_Provider",
        transfer_group: KEY,
        metadata: { owner_id: ARGS.ownerId, payout_key: KEY },
      },
      { idempotencyKey: KEY },
    );
  });

  it("returns an earlier transfer for the same key instead of paying twice", async () => {
    // A rerun more than 24 hours after a crash, when Stripe has forgotten
    // the idempotency key.
    const { client, adapter } = fakeStripe({
      earlier: [{ id: "tr_Earlier", amount: 2_500, currency: "usd" }],
    });

    await expect(adapter.createTransfer(ARGS)).resolves.toEqual({
      status: "transferred",
      transferId: "tr_Earlier",
    });
    expect(client.transfers.list).toHaveBeenCalledWith({
      destination: "acct_Provider",
      transfer_group: KEY,
      limit: 1,
    });
    expect(client.transfers.create).not.toHaveBeenCalled();
  });

  it("throws when an earlier transfer for the key has a different amount", async () => {
    const { client, adapter } = fakeStripe({
      earlier: [{ id: "tr_Earlier", amount: 9_999, currency: "usd" }],
    });

    await expect(adapter.createTransfer(ARGS)).rejects.toThrow(/tr_Earlier/);
    expect(client.transfers.create).not.toHaveBeenCalled();
  });

  it("reports a refused transfer as failed, with Stripe's reason", async () => {
    const { adapter } = fakeStripe({
      create: async () => {
        throw new Stripe.errors.StripeInvalidRequestError({
          type: "invalid_request_error",
          code: "balance_insufficient",
          message: "You have insufficient available funds in your Stripe account.",
        });
      },
    });

    await expect(adapter.createTransfer(ARGS)).resolves.toEqual({
      status: "failed",
      reason: "balance_insufficient: You have insufficient available funds in your Stripe account.",
    });
  });

  it("throws when the outcome is unknown, so the payout stays held", async () => {
    const { adapter } = fakeStripe({
      create: async () => {
        throw new Stripe.errors.StripeConnectionError({
          type: "api_error",
          message: "socket hang up",
        });
      },
    });

    await expect(adapter.createTransfer(ARGS)).rejects.toThrow("socket hang up");
  });
});

describe("setDailyPayoutSchedule", () => {
  it("sets a daily interval on the connected account", async () => {
    const { client, adapter } = fakeStripe();

    await adapter.setDailyPayoutSchedule("acct_Provider");

    expect(client.balanceSettings.update).toHaveBeenCalledWith(
      { payments: { payouts: { schedule: { interval: "daily" } } } },
      { stripeAccount: "acct_Provider" },
    );
  });
});

describe("platformAvailableBalanceCents", () => {
  it("counts only available US dollars, never pending funds", async () => {
    const { adapter } = fakeStripe();

    await expect(adapter.platformAvailableBalanceCents()).resolves.toBe(7_000);
  });
});

describe("readPayoutAccount", () => {
  it("reads the status and the country, uppercased", async () => {
    const { client, adapter } = fakeStripe();

    await expect(adapter.readPayoutAccount("acct_Provider")).resolves.toEqual({
      status: "verified",
      country: "GB",
    });
    expect(client.v2.core.accounts.retrieve).toHaveBeenCalledWith("acct_Provider", {
      include: ["configuration.recipient", "identity"],
    });
  });
});
