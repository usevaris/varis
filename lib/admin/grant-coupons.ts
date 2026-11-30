import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { GRANT_COUPON_MAX_CENTS } from "@/lib/constants";
import { centsToCredits, formatCredits, parseDollarsToCents } from "@/lib/money";

// Minting and listing grant coupons on /a/admin/f. One function per admin_
// function in supabase/schemas/public/helpers/grant_coupons.sql. Each takes
// the verified user's ID first, which the database checks against
// private.platform_admins. Redeeming lives in lib/payments/grant-coupons.ts.

export interface GrantCoupon {
  id: string;
  code: string;
  credits: number;
  created_at: string;
  /** Null only on coupons minted before expiry existed. */
  expires_at: string | null;
  created_by_email: string | null;
  consumed_at: string | null;
  consumed_by_email: string | null;
  consumed_owner_id: string | null;
}

export type MintedGrantCoupon = Pick<
  GrantCoupon,
  "id" | "code" | "credits" | "created_at"
> & { expires_at: string };

/** Why a coupon amount is not allowed, or null when it is. */
export function grantCouponAmountError(amountCents: number | null): string | null {
  if (amountCents === null) return "Enter an amount in dollars and cents.";
  if (amountCents < 1) return "Enter an amount above $0.";
  if (amountCents > GRANT_COUPON_MAX_CENTS) {
    return `The maximum coupon is ${formatCredits(centsToCredits(GRANT_COUPON_MAX_CENTS))}.`;
  }
  return null;
}

/** Why a coupon expiry is not allowed, or null when it is. */
export function grantCouponExpiryError(
  expiresAt: Date,
  now: Date = new Date(),
): string | null {
  if (Number.isNaN(expiresAt.getTime())) return "Choose an expiry date.";
  if (expiresAt <= now) return "Choose an expiry date in the future.";
  return null;
}

/**
 * Mints a coupon for a dollar amount the admin typed, redeemable until
 * expiresAt, an ISO timestamp. Throws a RangeError with a message for the
 * admin when the amount or the expiry isn't allowed.
 */
export async function mintGrantCoupon(
  userId: string,
  input: { amount: string; expiresAt: string },
): Promise<MintedGrantCoupon> {
  const amountCents = parseDollarsToCents(input.amount);
  const amountError = grantCouponAmountError(amountCents);
  if (amountError || amountCents === null) {
    throw new RangeError(amountError ?? "Enter an amount in dollars and cents.");
  }

  const expiresAt = new Date(input.expiresAt);
  const expiryError = grantCouponExpiryError(expiresAt);
  if (expiryError) throw new RangeError(expiryError);

  const { data, error } = await adminClient()
    .rpc("admin_mint_grant_coupon", {
      arg_user_id: userId,
      arg_credits: centsToCredits(amountCents),
      arg_expires_at: expiresAt.toISOString(),
    })
    .single<MintedGrantCoupon>();
  if (error) throw error;
  return data;
}

export async function readGrantCoupons(
  userId: string,
  limit: number,
): Promise<GrantCoupon[]> {
  const { data, error } = await adminClient()
    .rpc("admin_grant_coupons", { arg_user_id: userId, arg_limit: limit });
  if (error) throw error;
  return (data ?? []) as GrantCoupon[];
}
