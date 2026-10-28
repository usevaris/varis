import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  allowed: true,
  rpcResult: { data: null, error: null } as {
    data: unknown;
    error: { code: string; message: string } | null;
  },
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
}));

vi.mock("@/lib/rate-limit", () => ({
  hitRateLimit: vi.fn(async () =>
    state.allowed
      ? { allowed: true }
      : { allowed: false, retryAfterSeconds: 1_800 }
  ),
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ name, args });
      return { single: async () => state.rpcResult };
    },
  }),
}));

import { parseGrantCouponCode, redeemGrantCoupon } from "./grant-coupons";
import { TopUpError } from "./top-up";

const actor = { userId: "user-1", ownerId: "var_ownr_00000000000001" };

beforeEach(() => {
  state.allowed = true;
  state.rpcResult = { data: { transaction_id: "var_trxn_1", credits: 200_000 }, error: null };
  state.rpcCalls = [];
});

describe("parseGrantCouponCode", () => {
  it("accepts eight characters of Crockford base32", () => {
    expect(parseGrantCouponCode("7KQ2MZ9D")).toBe("7KQ2MZ9D");
    expect(parseGrantCouponCode("00000000")).toBe("00000000");
  });

  it("ignores case, spaces, and dashes", () => {
    expect(parseGrantCouponCode(" 7kq2-mz9d ")).toBe("7KQ2MZ9D");
  });

  it("reads O as 0, and I and L as 1", () => {
    expect(parseGrantCouponCode("7KQOMZIL")).toBe("7KQ0MZ11");
  });

  it("refuses anything else", () => {
    expect(parseGrantCouponCode("7KQ2MZ9")).toBeNull();
    expect(parseGrantCouponCode("7KQ2MZ9DX")).toBeNull();
    expect(parseGrantCouponCode("7KQ2MZ9U")).toBeNull();
    expect(parseGrantCouponCode("7KQ2MZ9!")).toBeNull();
    expect(parseGrantCouponCode("")).toBeNull();
  });
});

describe("redeemGrantCoupon", () => {
  it("redeems for the actor's owner and user", async () => {
    await expect(redeemGrantCoupon(actor, "7kq2-mz9d")).resolves.toEqual({
      credits: 200_000,
    });
    expect(state.rpcCalls).toEqual([{
      name: "redeem_grant_coupon",
      args: {
        arg_owner_id: actor.ownerId,
        arg_user_id: actor.userId,
        arg_code: "7KQ2MZ9D",
      },
    }]);
  });

  it("refuses a malformed code without asking the database", async () => {
    await expect(redeemGrantCoupon(actor, "123")).rejects.toBeInstanceOf(TopUpError);
    expect(state.rpcCalls).toEqual([]);
  });

  it("says the same thing for a wrong or used code", async () => {
    state.rpcResult = { data: null, error: { code: "P0002", message: "coupon_invalid" } };
    await expect(redeemGrantCoupon(actor, "7KQ2MZ9D")).rejects.toThrow(
      "That coupon code isn't valid or has already been used.",
    );
  });

  it("says when a code has expired", async () => {
    state.rpcResult = { data: null, error: { code: "P0002", message: "coupon_expired" } };
    await expect(redeemGrantCoupon(actor, "7KQ2MZ9D")).rejects.toThrow(
      "That coupon has expired.",
    );
  });

  it("stops at the rate limit, before the database", async () => {
    state.allowed = false;
    await expect(redeemGrantCoupon(actor, "7KQ2MZ9D")).rejects.toThrow(
      "Too many coupon attempts. Try again in 30 minutes.",
    );
    expect(state.rpcCalls).toEqual([]);
  });

  it("passes any other database error through", async () => {
    state.rpcResult = { data: null, error: { code: "42501", message: "not_a_member" } };
    const err = await redeemGrantCoupon(actor, "7KQ2MZ9D").catch((e) => e);
    expect(err).not.toBeInstanceOf(TopUpError);
  });
});
