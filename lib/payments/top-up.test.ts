import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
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
        eq: () => ({ single: async () => ({ data: { name: "Acme" }, error: null }) }),
      }),
    }),
  }),
}));

import {
  chargeOwnerSavedCard,
  listOwnerSavedCards,
  startTopUpCheckout,
  TopUpError,
} from "./top-up";

const actor = { userId: "user-1", ownerId: "var_ownr_00000000000001" };

beforeEach(() => {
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

  it.each([999, 200_001, 1_000.5])(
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
