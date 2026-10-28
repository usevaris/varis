import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ name, args });
      return {
        single: async () => ({
          data: { id: "var_gcpn_1", code: "7KQ2MZ9D", credits: args.arg_credits },
          error: null,
        }),
      };
    },
  }),
}));

import {
  grantCouponAmountError,
  grantCouponExpiryError,
  mintGrantCoupon,
} from "./grant-coupons";

const inAWeek = () => new Date(Date.now() + 7 * 86_400_000).toISOString();

beforeEach(() => {
  state.rpcCalls = [];
});

describe("grantCouponAmountError", () => {
  it("allows a cent up to $100", () => {
    expect(grantCouponAmountError(1)).toBeNull();
    expect(grantCouponAmountError(2_000)).toBeNull();
    expect(grantCouponAmountError(10_000)).toBeNull();
  });

  it("refuses nothing, zero, and above $100", () => {
    expect(grantCouponAmountError(null)).not.toBeNull();
    expect(grantCouponAmountError(0)).not.toBeNull();
    expect(grantCouponAmountError(10_001)).toBe("The maximum coupon is $100.00.");
  });
});

describe("grantCouponExpiryError", () => {
  const now = new Date("2026-10-28T12:00:00Z");

  it("allows any moment after now", () => {
    expect(grantCouponExpiryError(new Date("2026-10-28T12:00:01Z"), now)).toBeNull();
  });

  it("refuses now, the past, and an unreadable date", () => {
    expect(grantCouponExpiryError(now, now)).not.toBeNull();
    expect(grantCouponExpiryError(new Date("2026-10-27T12:00:00Z"), now)).not.toBeNull();
    expect(grantCouponExpiryError(new Date("not a date"), now)).toBe("Choose an expiry date.");
  });
});

describe("mintGrantCoupon", () => {
  it("mints the typed dollars as credits, with the expiry, for the admin", async () => {
    const expiresAt = inAWeek();
    const coupon = await mintGrantCoupon("user-1", { amount: "20", expiresAt });
    expect(state.rpcCalls).toEqual([{
      name: "admin_mint_grant_coupon",
      args: { arg_user_id: "user-1", arg_credits: 200_000, arg_expires_at: expiresAt },
    }]);
    expect(coupon.code).toBe("7KQ2MZ9D");
  });

  it("refuses an amount it can't mint, without asking the database", async () => {
    const expiresAt = inAWeek();
    await expect(mintGrantCoupon("user-1", { amount: "100.01", expiresAt }))
      .rejects.toBeInstanceOf(RangeError);
    await expect(mintGrantCoupon("user-1", { amount: "twenty", expiresAt }))
      .rejects.toBeInstanceOf(RangeError);
    expect(state.rpcCalls).toEqual([]);
  });

  it("refuses an expiry in the past, without asking the database", async () => {
    await expect(
      mintGrantCoupon("user-1", { amount: "20", expiresAt: "2020-01-01T00:00:00Z" }),
    ).rejects.toThrow("Choose an expiry date in the future.");
    expect(state.rpcCalls).toEqual([]);
  });
});
