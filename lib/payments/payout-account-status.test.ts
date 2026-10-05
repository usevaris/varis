import { describe, expect, it } from "vitest";
import { payoutAccountStatus } from "./stripe";

describe("payoutAccountStatus", () => {
  it("is verified once transfers are active", () => {
    expect(payoutAccountStatus({ status: "active", status_details: [] }))
      .toBe("verified");
  });

  it("is pending before Stripe reports the capability", () => {
    expect(payoutAccountStatus(undefined)).toBe("pending");
    expect(payoutAccountStatus({ status: "pending", status_details: [] }))
      .toBe("pending");
  });

  it("is pending while the provider only has information to give", () => {
    // Every new account starts restricted this way, until onboarding is done.
    expect(
      payoutAccountStatus({
        status: "restricted",
        status_details: [{ resolution: "provide_info" }],
      }),
    ).toBe("pending");
  });

  it("is restricted when the provider can't fix it by onboarding", () => {
    expect(
      payoutAccountStatus({
        status: "restricted",
        status_details: [{ resolution: "contact_stripe" }],
      }),
    ).toBe("restricted");
    expect(payoutAccountStatus({ status: "rejected", status_details: [] }))
      .toBe("restricted");
    expect(payoutAccountStatus({ status: "unsupported", status_details: [] }))
      .toBe("restricted");
  });
});
