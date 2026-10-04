import { beforeEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";

vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_unused";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret";
});

const db = vi.hoisted(() => ({
  calls: [] as Record<string, unknown>[],
  credited: new Set<string>(),
  fail: false,
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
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

beforeEach(() => {
  db.calls = [];
  db.credited = new Set();
  db.fail = false;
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
});
