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

import { grantCouponAmountError, mintGrantCoupon } from "./grant-coupons";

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

describe("mintGrantCoupon", () => {
  it("mints the typed dollars as credits, for the admin", async () => {
    const coupon = await mintGrantCoupon("user-1", "20");
    expect(state.rpcCalls).toEqual([{
      name: "admin_mint_grant_coupon",
      args: { arg_user_id: "user-1", arg_credits: 200_000 },
    }]);
    expect(coupon.code).toBe("7KQ2MZ9D");
  });

  it("refuses an amount it can't mint, without asking the database", async () => {
    await expect(mintGrantCoupon("user-1", "100.01")).rejects.toBeInstanceOf(RangeError);
    await expect(mintGrantCoupon("user-1", "twenty")).rejects.toBeInstanceOf(RangeError);
    expect(state.rpcCalls).toEqual([]);
  });
});
