"use server";

import { headers } from "next/headers";
import {
  startFundingLinkCheckout,
  TopUpError,
} from "@/lib/payments/top-up";
import { hitRateLimit, ipSubject } from "@/lib/rate-limit";
import { reportError } from "@/lib/error-reporting";

export type FundingCheckoutResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

/**
 * A guest Checkout for the owner the token names. The token is checked again
 * here: the page that called this proves nothing. Limited per IP
 * ("fundCheckout" in lib/rate-limit.ts), so the link can't be used to open
 * Checkout sessions in bulk.
 */
export async function startFundingCheckoutAction(
  token: string,
  amountCents: number,
): Promise<FundingCheckoutResult> {
  const limit = await hitRateLimit("fundCheckout", ipSubject(await headers()));
  if (!limit.allowed) {
    const minutes = Math.ceil(limit.retryAfterSeconds / 60);
    return {
      ok: false,
      error: `Too many attempts. Wait ${minutes} minute${minutes === 1 ? "" : "s"} and try again.`,
    };
  }

  try {
    const { url } = await startFundingLinkCheckout(token, amountCents);
    return { ok: true, url };
  } catch (err) {
    if (err instanceof TopUpError) return { ok: false, error: err.message };
    console.error("[fund] checkout failed", err);
    reportError(err, { where: "stripe.funding_checkout" });
    return { ok: false, error: "Could not start the payment. Try again." };
  }
}
