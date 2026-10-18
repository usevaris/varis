import { beforeEach, describe, expect, it, vi } from "vitest";

// syncPayoutAccountStatus: what the account webhook stores about a
// connected account, and when it gets daily bank payouts.

const state = vi.hoisted(() => ({
  account: { status: "pending", country: "US" as string | null },
  known: true,
  rpcs: [] as { name: string; args: Record<string, unknown> }[],
  scheduled: [] as string[],
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.rpcs.push({ name, args });
      if (name === "set_payouts_status") {
        return { data: state.known ? "var_ownr_00000000000001" : null, error: null };
      }
      return { data: "var_ownr_00000000000001", error: null };
    },
  }),
}));

vi.mock("./stripe", () => ({
  paymentAdapter: () => ({
    readPayoutAccount: async () => state.account,
    setDailyPayoutSchedule: async (accountId: string) => {
      state.scheduled.push(accountId);
    },
  }),
}));

import { syncPayoutAccountStatus } from "./payouts";

beforeEach(() => {
  state.account = { status: "pending", country: "US" };
  state.known = true;
  state.rpcs = [];
  state.scheduled = [];
});

describe("syncPayoutAccountStatus", () => {
  it("stores the status and the country while onboarding is unfinished", async () => {
    await expect(syncPayoutAccountStatus("acct_One")).resolves.toBe("pending");

    expect(state.rpcs).toEqual([
      {
        name: "set_payouts_status",
        args: {
          arg_stripe_account_id: "acct_One",
          arg_payouts_status: "pending",
          arg_payout_country: "US",
        },
      },
    ]);
    expect(state.scheduled).toEqual([]);
  });

  it("sets daily bank payouts once the account is verified", async () => {
    state.account = { status: "verified", country: "GB" };

    await syncPayoutAccountStatus("acct_One");

    expect(state.scheduled).toEqual(["acct_One"]);
  });

  it("passes a null country when Stripe reports none", async () => {
    state.account = { status: "pending", country: null };

    await syncPayoutAccountStatus("acct_One");

    expect(state.rpcs[0].args.arg_payout_country).toBeNull();
  });

  it("changes nothing more for an account Varis never recorded", async () => {
    state.account = { status: "verified", country: "US" };
    state.known = false;

    await syncPayoutAccountStatus("acct_Stranger");

    expect(state.scheduled).toEqual([]);
  });
});
