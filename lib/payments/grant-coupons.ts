import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import type { Actor } from "@/lib/supabase/actor";
import { hitRateLimit } from "@/lib/rate-limit";
import { TopUpError } from "./top-up";

// Redeeming a grant coupon from the top-up modal, for a signed-in member
// acting for their owner. Minting lives in lib/admin/grant-coupons.ts.
//
// The actor comes from resolveActor, never from the browser.
// public.redeem_grant_coupon checks the membership again, locks the coupon,
// and writes the grant row, so the balance moves at once. No processor is
// involved.

const INVALID_CODE = "That coupon code isn't valid or has already been used.";

/**
 * Eight characters of Crockford base32, from what someone typed. Case,
 * spaces, and dashes are ignored, and O reads as 0, I and L as 1, as
 * Crockford's decoding does, so a misread code still redeems. U is not in
 * the alphabet, so a code with one is refused.
 */
export function parseGrantCouponCode(input: string): string | null {
  const code = input
    .replace(/[\s-]/g, "")
    .toUpperCase()
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(code) ? code : null;
}

/** Redeems the coupon for the actor's owner. Returns the credits added. */
export async function redeemGrantCoupon(
  actor: Actor,
  input: string,
): Promise<{ credits: number }> {
  // Counted before the code is even parsed, so malformed guesses count too.
  const limit = await hitRateLimit("grantCoupon", actor.userId);
  if (!limit.allowed) {
    const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
    throw new TopUpError(
      `Too many coupon attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
    );
  }

  const code = parseGrantCouponCode(input);
  if (!code) throw new TopUpError(INVALID_CODE);

  const { data, error } = await adminClient()
    .rpc("redeem_grant_coupon", {
      arg_owner_id: actor.ownerId,
      arg_user_id: actor.userId,
      arg_code: code,
    })
    .single<{ transaction_id: string; credits: number }>();

  if (error) {
    if (error.message === "coupon_expired") {
      throw new TopUpError("That coupon has expired.");
    }
    if (error.code === "P0002") throw new TopUpError(INVALID_CODE);
    throw error;
  }
  return { credits: data.credits };
}
