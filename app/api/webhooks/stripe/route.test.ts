import { beforeEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";

vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_unused";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret";
  process.env.PLATFORM_ALERT_EMAIL = "alerts@test.usevaris.com";
});

const mail = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[] }));

vi.mock("@/lib/email/resend", () => ({
  sendEmail: async (email: Record<string, unknown>) => {
    mail.sent.push(email);
    return { ok: true, id: "email_1" };
  },
}));

const db = vi.hoisted(() => ({
  payouts: [] as Record<string, unknown>[],
  calls: [] as Record<string, unknown>[],
  credited: new Set<string>(),
  fail: false,
  reversal: [] as { reversal_id: string; reversed_credits: number; created: boolean }[],
  reversals: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      if (name === "record_platform_payout") {
        const seen = db.payouts.some((p) =>
          p.arg_stripe_payout_id === args.arg_stripe_payout_id &&
          p.arg_kind === args.arg_kind
        );
        if (!seen) db.payouts.push(args);
        return Promise.resolve({ data: !seen, error: null });
      }
      if (name === "reverse_payout") {
        db.reversals.push(args);
        return Promise.resolve({ data: db.reversal, error: null });
      }
      if (name !== "credit_topup") throw new Error(`unexpected rpc ${name}`);
      db.calls.push(args);
      const reference = args.arg_external_reference as string;
      const result = db.fail
        ? { data: null, error: { message: "connection reset" } }
        : {
          data: {
            transaction_id: `var_trxn_${reference}`,
            credited: !db.credited.has(reference),
          },
          error: null,
        };
      if (!db.fail) db.credited.add(reference);
      return { single: async () => result };
    },
  }),
}));

import { POST } from "./route";

const SECRET = "whsec_test_secret";
const stripe = new Stripe("sk_test_unused");

function paymentEvent(
  overrides: {
    type?: string;
    metadata?: Record<string, string>;
    amountReceived?: number;
    currency?: string;
  } = {},
) {
  return {
    id: "evt_test_1",
    object: "event",
    type: overrides.type ?? "payment_intent.succeeded",
    data: {
      object: {
        id: "pi_test_1",
        object: "payment_intent",
        amount_received: overrides.amountReceived ?? 5_000,
        currency: overrides.currency ?? "usd",
        metadata: overrides.metadata ??
          { owner_id: "var_ownr_00000000000001", credits: "500000" },
      },
    },
  };
}

function deliver(event: unknown, { signWith = SECRET } = {}) {
  const payload = JSON.stringify(event);
  const signature = stripe.webhooks.generateTestHeaderString({
    payload,
    secret: signWith,
  });
  return POST(
    new Request("http://localhost/api/webhooks/stripe", {
      method: "POST",
      headers: { "stripe-signature": signature },
      body: payload,
    }),
  );
}

function payoutEvent(
  type: "payout.paid" | "payout.failed",
  overrides: { account?: string } = {},
) {
  return {
    id: "evt_payout_1",
    object: "event",
    type,
    created: 1_791_160_000,
    ...(overrides.account ? { account: overrides.account } : {}),
    data: {
      object: { id: "po_Test1", object: "payout", amount: 1_500, currency: "usd" },
    },
  };
}

beforeEach(() => {
  mail.sent = [];
  db.payouts = [];
  db.calls = [];
  db.credited = new Set();
  db.fail = false;
  db.reversal = [];
  db.reversals = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("POST /api/webhooks/stripe", () => {
  it("credits a top-up once, with the payment as its reference", async () => {
    const response = await deliver(paymentEvent());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: "credited" });
    expect(db.calls).toEqual([{
      arg_owner_id: "var_ownr_00000000000001",
      arg_credits: 500_000,
      arg_external_reference: "pi_test_1",
    }]);
  });

  it("answers a redelivery with 200 and credits nothing more", async () => {
    await deliver(paymentEvent());
    const again = await deliver(paymentEvent());

    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ outcome: "already_credited" });
  });

  it("rejects a request signed with the wrong secret, touching nothing", async () => {
    const response = await deliver(paymentEvent(), { signWith: "whsec_wrong" });

    expect(response.status).toBe(400);
    expect(db.calls).toEqual([]);
  });

  it("rejects a request with no signature", async () => {
    const response = await POST(
      new Request("http://localhost/api/webhooks/stripe", {
        method: "POST",
        body: JSON.stringify(paymentEvent()),
      }),
    );

    expect(response.status).toBe(400);
    expect(db.calls).toEqual([]);
  });

  it("ignores a payment Varis did not create, such as stripe trigger's", async () => {
    const response = await deliver(paymentEvent({ metadata: {} }));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: "ignored" });
    expect(db.calls).toEqual([]);
  });

  it("ignores events other than a succeeded payment", async () => {
    const response = await deliver(
      paymentEvent({ type: "payment_intent.created" }),
    );

    expect(await response.json()).toMatchObject({ outcome: "ignored" });
    expect(db.calls).toEqual([]);
  });

  it("credits nothing when the money received disagrees with the metadata", async () => {
    const response = await deliver(paymentEvent({ amountReceived: 4_999 }));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: "amount_mismatch" });
    expect(db.calls).toEqual([]);
  });

  it("ignores a payment in another currency", async () => {
    const response = await deliver(paymentEvent({ currency: "eur" }));

    expect(await response.json()).toMatchObject({ outcome: "ignored" });
    expect(db.calls).toEqual([]);
  });

  it("answers 500 when the database fails, so Stripe retries", async () => {
    db.fail = true;
    const response = await deliver(paymentEvent());

    expect(response.status).toBe(500);
  });

  it("records a payout to the platform's bank, once", async () => {
    const first = await deliver(payoutEvent("payout.paid"));
    const again = await deliver(payoutEvent("payout.paid"));

    expect(await first.json()).toMatchObject({ outcome: "payout_recorded" });
    expect(await again.json()).toMatchObject({ outcome: "payout_already_recorded" });
    expect(db.payouts).toEqual([{
      arg_stripe_payout_id: "po_Test1",
      arg_kind: "paid",
      arg_amount_credits: 150_000,
      arg_occurred_at: new Date(1_791_160_000 * 1000).toISOString(),
    }]);
  });

  it("records a payout the bank returned as failed", async () => {
    await deliver(payoutEvent("payout.paid"));
    await deliver(payoutEvent("payout.failed"));

    expect(db.payouts.map((p) => p.arg_kind)).toEqual(["paid", "failed"]);
  });

  it("ignores a payout on a connected provider's account", async () => {
    const response = await deliver(
      payoutEvent("payout.paid", { account: "acct_Provider1" }),
    );

    expect(await response.json()).toMatchObject({ outcome: "ignored" });
    expect(db.payouts).toEqual([]);
  });

  function reversalEvent(amountReversed = 1_000) {
    return {
      id: "evt_reversal_1",
      object: "event",
      type: "transfer.reversed",
      created: 1_791_160_000,
      data: {
        object: {
          id: "tr_Provider1",
          object: "transfer",
          amount: 3_000,
          amount_reversed: amountReversed,
          currency: "usd",
          destination: "acct_Provider1",
        },
      },
    };
  }

  it("records a reversed provider transfer against its payout, in credits, without mailing", async () => {
    db.reversal = [{ reversal_id: "var_trxn_rev", reversed_credits: 100_000, created: true }];

    const response = await deliver(reversalEvent());

    expect(await response.json()).toMatchObject({ outcome: "reversal_recorded" });
    expect(db.reversals).toEqual([{
      arg_transfer_id: "tr_Provider1",
      arg_reversed_credits: 100_000,
      arg_reason: "transfer reversed in Stripe",
    }]);
    expect(mail.sent).toEqual([]);
  });

  it("answers a redelivered reversal with 200 and mails nothing", async () => {
    db.reversal = [{ reversal_id: "var_trxn_rev", reversed_credits: 100_000, created: false }];

    const response = await deliver(reversalEvent());

    expect(await response.json()).toMatchObject({ outcome: "reversal_already_recorded" });
    expect(mail.sent).toEqual([]);
  });

  it("mails when a second, larger reversal can't be recorded", async () => {
    db.reversal = [{ reversal_id: "var_trxn_rev", reversed_credits: 100_000, created: false }];

    const response = await deliver(reversalEvent(2_000));

    expect(await response.json()).toMatchObject({ outcome: "reversal_not_recorded" });
    expect(mail.sent).toEqual([
      expect.objectContaining({ text: expect.stringContaining("record the difference by hand") }),
    ]);
  });

  it("mails when the transfer is not a Varis payout", async () => {
    const response = await deliver(reversalEvent());

    expect(await response.json()).toMatchObject({ outcome: "reversal_not_recorded" });
    expect(mail.sent).toEqual([
      expect.objectContaining({ text: expect.stringContaining("No Varis payout has this transfer") }),
    ]);
  });
});
