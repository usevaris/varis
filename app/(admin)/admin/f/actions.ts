"use server";

import { refresh } from "next/cache";
import { requirePlatformAdmin } from "@/lib/admin/gate";
import { type MintedGrantCoupon, mintGrantCoupon } from "@/lib/admin/grant-coupons";
import { reportError } from "@/lib/error-reporting";

// The admin portal's one write. The user comes from the session through
// requirePlatformAdmin, and the database checks it again.

export type MintGrantCouponResult =
  | { ok: true; coupon: MintedGrantCoupon }
  | { ok: false; error: string };

/** Mints a coupon for the dollar amount typed, and refreshes the list. */
export async function mintGrantCouponAction(
  amountInput: string,
): Promise<MintGrantCouponResult> {
  const { userId } = await requirePlatformAdmin();
  try {
    const coupon = await mintGrantCoupon(userId, amountInput);
    refresh();
    return { ok: true, coupon };
  } catch (err) {
    if (err instanceof RangeError) return { ok: false, error: err.message };
    reportError(err, { where: "admin.mint_grant_coupon", userId });
    return { ok: false, error: "Could not mint the coupon. Try again." };
  }
}
