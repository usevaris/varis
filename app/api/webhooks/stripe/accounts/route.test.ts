import { beforeEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";

vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_unused";
  process.env.STRIPE_ACCOUNT_WEBHOOK_SECRET = "whsec_test_accounts";
  process.env.PLATFORM_ALERT_EMAIL = "alerts@test.usevaris.com";
});

const mail = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[] }));

vi.mock("@/lib/email/resend", () => ({
  sendEmail: async (email: Record<string, unknown>) => {
    mail.sent.push(email);
    return { ok: true, id: "email_1" };
  },
}));

const sync = vi.hoisted(() => ({
  calls: [] as string[],
  fail: false,
}));

vi.mock("@/lib/payments/payouts", () => ({
  syncPayoutAccountStatus: async (accountId: string) => {
    sync.calls.push(accountId);
    if (sync.fail) throw new Error("connection reset");
    return "verified";
  },
}));

import { POST } from "./route";

const SECRET = "whsec_test_accounts";
const stripe = new Stripe("sk_test_unused");

function thinEvent(
  type: string,
  relatedObject: Record<string, string> | null = {
    id: "acct_test_1",
    type: "v2.core.account",
    url: "/v2/core/accounts/acct_test_1",
  },
) {
  return {
    id: "evt_test_1",
    object: "v2.core.event",
    type,
    created: "2026-10-05T12:00:00.000Z",
    livemode: false,
    related_object: relatedObject,
  };
}

function deliver(event: unknown, { signWith = SECRET } = {}) {
  const payload = JSON.stringify(event);
  const signature = stripe.webhooks.generateTestHeaderString({
    payload,
    secret: signWith,
  });
  return POST(
    new Request("http://localhost/api/webhooks/stripe/accounts", {
      method: "POST",
      headers: { "stripe-signature": signature },
      body: payload,
    }),
  );
}

beforeEach(() => {
  mail.sent = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
  sync.calls = [];
  sync.fail = false;
});

describe("POST /api/webhooks/stripe/accounts", () => {
  it.each([
    "v2.core.account.updated",
    "v2.core.account[requirements].updated",
    "v2.core.account[configuration.recipient].capability_status_updated",
  ])("syncs the account named by %s", async (type) => {
    const response = await deliver(thinEvent(type));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      received: true,
      outcome: "synced",
      status: "verified",
    });
    expect(sync.calls).toEqual(["acct_test_1"]);
  });

  it("ignores events about other things", async () => {
    const response = await deliver(
      thinEvent("v2.core.account_link.returned", {
        id: "acctlink_1",
        type: "v2.core.account_link",
        url: "/v2/core/account_links/acctlink_1",
      }),
    );
    expect(await response.json()).toEqual({
      received: true,
      outcome: "ignored",
    });
    expect(sync.calls).toEqual([]);
  });

  it("ignores an account event that names no account", async () => {
    const response = await deliver(
      thinEvent("v2.core.account.updated", null),
    );
    expect(await response.json()).toMatchObject({ outcome: "ignored" });
    expect(sync.calls).toEqual([]);
  });

  it("rejects a request signed with another secret", async () => {
    const response = await deliver(thinEvent("v2.core.account.updated"), {
      signWith: "whsec_someone_else",
    });
    expect(response.status).toBe(400);
    expect(sync.calls).toEqual([]);
  });

  it("rejects a request with no signature", async () => {
    const response = await POST(
      new Request("http://localhost/api/webhooks/stripe/accounts", {
        method: "POST",
        body: JSON.stringify(thinEvent("v2.core.account.updated")),
      }),
    );
    expect(response.status).toBe(400);
  });

  it("answers 500 when the sync fails, so Stripe retries", async () => {
    sync.fail = true;
    const response = await deliver(thinEvent("v2.core.account.updated"));
    expect(response.status).toBe(500);
  });

  it("alerts on a provider's failed bank payout, and syncs nothing", async () => {
    const response = await deliver({
      ...thinEvent("v1.payout.failed", {
        id: "po_Provider1",
        type: "payout",
        url: "/v1/payouts/po_Provider1",
      }),
      context: "acct_Provider1",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, outcome: "alerted" });
    expect(sync.calls).toEqual([]);
    expect(mail.sent).toEqual([
      expect.objectContaining({
        to: "alerts@test.usevaris.com",
        text: expect.stringContaining("po_Provider1"),
        subject: expect.stringContaining("acct_Provider1"),
        idempotencyKey: "stripe-event-evt_test_1",
      }),
    ]);
  });

  it("ignores a failed payout with no connected account", async () => {
    const response = await deliver(
      thinEvent("v1.payout.failed", { id: "po_Platform", type: "payout", url: "/v1/payouts/po_Platform" }),
    );

    expect(await response.json()).toMatchObject({ outcome: "ignored" });
    expect(mail.sent).toEqual([]);
  });
});
