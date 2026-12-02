import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  ownerExists: true,
  customerId: null as string | null,
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
}));

const adapter = vi.hoisted(() => ({
  createCustomer: vi.fn(async () => "cus_New"),
  listSavedCards: vi.fn(async () => []),
  removeSavedCard: vi.fn(async () => {}),
  createTopUpCheckout: vi.fn(async () => ({ url: "https://checkout.stripe.test/pay" })),
  chargeSavedCard: vi.fn(),
}));

vi.mock("./stripe", () => ({ paymentAdapter: () => adapter }));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ name, args });
      if (name === "owner_stripe_customer_id") {
        return { data: state.customerId, error: null };
      }
      if (name === "set_owner_stripe_customer_id") {
        state.customerId ??= args.arg_stripe_customer_id as string;
        return { data: state.customerId, error: null };
      }
      throw new Error(`unexpected rpc ${name}`);
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: { name: "Acme" }, error: null }),
          maybeSingle: async () => ({
            data: state.ownerExists ? { name: "Acme" } : null,
            error: null,
          }),
        }),
      }),
    }),
  }),
}));

import {
  chargeOwnerSavedCard,
  listOwnerSavedCards,
  readFundingPage,
  startFundingLinkCheckout,
  startTopUpCheckout,
  TopUpError,
} from "./top-up";
import { createFundingLink } from "./funding-link";

process.env.LINK_SIGNING_SECRET = "test-funding-secret";

const actor = { userId: "user-1", ownerId: "var_ownr_00000000000001" };

function fundingToken(now = new Date()) {
  return createFundingLink({
    ownerId: actor.ownerId,
    shortfallCredits: 123_456,
    now,
  }).split("/fund/")[1];
}

beforeEach(() => {
  state.ownerExists = true;
  state.customerId = null;
  state.rpcCalls = [];
  vi.clearAllMocks();
});

describe("startTopUpCheckout", () => {
  it("creates the owner's Stripe customer once and checks out on it", async () => {
    await startTopUpCheckout(actor, 2_500);
    await startTopUpCheckout(actor, 5_000);

    expect(adapter.createCustomer).toHaveBeenCalledTimes(1);
    expect(adapter.createCustomer).toHaveBeenCalledWith({
      ownerId: actor.ownerId,
      ownerName: "Acme",
    });
    expect(adapter.createTopUpCheckout).toHaveBeenLastCalledWith(
      expect.objectContaining({
        amountCents: 5_000,
        customerId: "cus_New",
        purpose: { ownerId: actor.ownerId, credits: 500_000, userId: "user-1" },
      }),
    );
  });

  it.each([1_499, 200_001, 1_500.5])(
    "rejects %d cents before touching Stripe",
    async (amountCents) => {
      await expect(startTopUpCheckout(actor, amountCents)).rejects
        .toBeInstanceOf(TopUpError);
      expect(adapter.createCustomer).not.toHaveBeenCalled();
      expect(adapter.createTopUpCheckout).not.toHaveBeenCalled();
    },
  );
});

describe("listOwnerSavedCards", () => {
  it("returns no cards, and creates no customer, for an owner who never paid", async () => {
    expect(await listOwnerSavedCards(actor)).toEqual([]);
    expect(adapter.listSavedCards).not.toHaveBeenCalled();
    expect(adapter.createCustomer).not.toHaveBeenCalled();
  });
});

describe("chargeOwnerSavedCard", () => {
  const charge = { cardId: "pm_1", amountCents: 5_000, idempotencyKey: "click-1" };

  it("charges the card on the owner's own customer", async () => {
    state.customerId = "cus_Owner";
    adapter.chargeSavedCard.mockResolvedValueOnce({ status: "succeeded", paymentId: "pi_1" });

    expect(await chargeOwnerSavedCard(actor, charge)).toEqual({
      status: "succeeded",
      paymentId: "pi_1",
    });
    expect(adapter.chargeSavedCard).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: "cus_Owner", cardId: "pm_1", idempotencyKey: "click-1" }),
    );
  });

  it("falls back to Checkout for the same amount when the bank wants 3D Secure", async () => {
    state.customerId = "cus_Owner";
    adapter.chargeSavedCard.mockResolvedValueOnce({ status: "requires_action" });

    expect(await chargeOwnerSavedCard(actor, charge)).toEqual({
      status: "checkout",
      url: "https://checkout.stripe.test/pay",
    });
    expect(adapter.createTopUpCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 5_000, customerId: "cus_Owner" }),
    );
  });

  it("refuses when the owner has no saved cards at all", async () => {
    await expect(chargeOwnerSavedCard(actor, charge)).rejects.toBeInstanceOf(TopUpError);
    expect(adapter.chargeSavedCard).not.toHaveBeenCalled();
  });
});

describe("funding links", () => {
  it("pays through guest Checkout for the owner the link names, saving nothing", async () => {
    state.customerId = "cus_Owner";
    const token = fundingToken();

    await startFundingLinkCheckout(token, 2_500);

    expect(adapter.createTopUpCheckout).toHaveBeenCalledWith({
      amountCents: 2_500,
      purpose: { ownerId: actor.ownerId, credits: 250_000 },
      customerId: null,
      successUrl: expect.stringMatching(new RegExp(`/fund/${token}\\?paid=1$`)),
      cancelUrl: expect.stringMatching(new RegExp(`/fund/${token}$`)),
    });
    expect(adapter.listSavedCards).not.toHaveBeenCalled();
    expect(adapter.chargeSavedCard).not.toHaveBeenCalled();
    expect(adapter.createCustomer).not.toHaveBeenCalled();
  });

  it("refuses an expired link before touching Stripe", async () => {
    const token = fundingToken(new Date(Date.now() - 31 * 60_000));

    await expect(startFundingLinkCheckout(token, 2_500)).rejects
      .toBeInstanceOf(TopUpError);
    expect(adapter.createTopUpCheckout).not.toHaveBeenCalled();
  });

  it("refuses a tampered link", async () => {
    const token = fundingToken();
    const forged = token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA");

    await expect(startFundingLinkCheckout(forged, 2_500)).rejects
      .toBeInstanceOf(TopUpError);
    expect(adapter.createTopUpCheckout).not.toHaveBeenCalled();
  });

  it("holds a link to the same $15 to $2,000 limits", async () => {
    await expect(startFundingLinkCheckout(fundingToken(), 1_499)).rejects
      .toBeInstanceOf(TopUpError);
    expect(adapter.createTopUpCheckout).not.toHaveBeenCalled();
  });

  it("suggests the shortfall, rounded up, and names the owner", async () => {
    expect(await readFundingPage(fundingToken())).toMatchObject({
      status: "valid",
      ownerName: "Acme",
      shortfallCredits: 123_456,
      // $12.35 short, held up to the $15 minimum.
      suggestedCents: 1_500,
      minutesLeft: 30,
    });
  });

  it("treats a link to an owner that no longer exists as invalid", async () => {
    state.ownerExists = false;
    expect(await readFundingPage(fundingToken())).toEqual({ status: "invalid" });
  });
});
