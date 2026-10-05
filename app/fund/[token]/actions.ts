"use server";

import {
  startFundingLinkCheckout,
  TopUpError,
} from "@/lib/payments/top-up";

export type FundingCheckoutResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

/**
 * A guest Checkout for the owner the token names. The token is checked again
 * here: the page that called this proves nothing.
 */
export async function startFundingCheckoutAction(
  token: string,
  amountCents: number,
): Promise<FundingCheckoutResult> {
  try {
    const { url } = await startFundingLinkCheckout(token, amountCents);
    return { ok: true, url };
  } catch (err) {
    if (err instanceof TopUpError) return { ok: false, error: err.message };
    console.error("[fund] checkout failed", err);
    return { ok: false, error: "Could not start the payment. Try again." };
  }
}
