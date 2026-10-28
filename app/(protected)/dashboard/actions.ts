"use server";

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { serverClient } from "@/lib/supabase/server";
import { resolveActor } from "@/lib/supabase/actor";
import { CardNotFoundError, type SavedCard } from "@/lib/payments/adapter";
import {
  chargeOwnerSavedCard,
  listOwnerSavedCards,
  removeOwnerSavedCard,
  startTopUpCheckout,
  TopUpError,
} from "@/lib/payments/top-up";
import { redeemGrantCoupon } from "@/lib/payments/grant-coupons";
import {
  continuePayoutOnboarding,
  openPayoutDashboard,
  type PayoutsStatus,
  PayoutsError,
  type PayoutsSummary,
  readOwnerPayouts,
  startPayoutOnboarding,
  syncOwnerPayoutsStatus,
} from "@/lib/payments/payouts";

export async function deleteAccountAction(): Promise<{ error?: string }> {
  const supabase = await serverClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "You must be signed in." };
  }

  // Deleting through the admin API cascades: auth.users -> public.users ->
  // public.members. The owner row is left behind (a user can create more than
  // one over time, and cleanup there is a separate, unrelated concern).
  const { error } = await adminClient().auth.admin.deleteUser(user.id);

  if (error) {
    return { error: "Couldn't delete your account. Try again." };
  }

  await supabase.auth.signOut();

  return {};
}

// --- Top-ups -----------------------------------------------------------------
//
// Thin wrappers over lib/payments/top-up.ts. The owner and user always come
// from the session through resolveActor, never from the browser.

export type TopUpActionResult<T> = { ok: true; data: T } | {
  ok: false;
  error: string;
};

/** A member-facing message for anything a top-up throws. */
function topUpFailure(err: unknown, fallback: string): { ok: false; error: string } {
  if (err instanceof TopUpError) return { ok: false, error: err.message };
  if (err instanceof CardNotFoundError) {
    return { ok: false, error: "That card is no longer saved. Choose another." };
  }
  console.error("[top-up]", err);
  reportError(err, { where: "stripe.top_up" });
  return { ok: false, error: fallback };
}

export async function listSavedCardsAction(): Promise<
  TopUpActionResult<SavedCard[]>
> {
  const auth = await resolveActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  try {
    return { ok: true, data: await listOwnerSavedCards(auth.actor) };
  } catch (err) {
    return topUpFailure(err, "Could not load your saved cards.");
  }
}

export async function removeSavedCardAction(
  cardId: string,
): Promise<TopUpActionResult<null>> {
  const auth = await resolveActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  try {
    await removeOwnerSavedCard(auth.actor, cardId);
    return { ok: true, data: null };
  } catch (err) {
    return topUpFailure(err, "Could not remove the card. Try again.");
  }
}

/** A Stripe Checkout URL for this amount. The browser goes there next. */
export async function startTopUpCheckoutAction(
  amountCents: number,
): Promise<TopUpActionResult<{ url: string }>> {
  const auth = await resolveActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  try {
    return { ok: true, data: await startTopUpCheckout(auth.actor, amountCents) };
  } catch (err) {
    return topUpFailure(err, "Could not start the payment. Try again.");
  }
}

export async function chargeSavedCardAction(input: {
  cardId: string;
  amountCents: number;
  /** One per click, so a double click is one charge. */
  idempotencyKey: string;
}): Promise<
  TopUpActionResult<Awaited<ReturnType<typeof chargeOwnerSavedCard>>>
> {
  const auth = await resolveActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  try {
    return { ok: true, data: await chargeOwnerSavedCard(auth.actor, input) };
  } catch (err) {
    return topUpFailure(err, "Could not charge the card. Try again.");
  }
}

/** Redeems a grant coupon. The balance moves before this returns. */
export async function redeemGrantCouponAction(
  code: string,
): Promise<TopUpActionResult<{ credits: number }>> {
  const auth = await resolveActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  try {
    return { ok: true, data: await redeemGrantCoupon(auth.actor, code) };
  } catch (err) {
    return topUpFailure(err, "Could not apply the coupon. Try again.");
  }
}

// --- Payouts -------------------------------------------------------------------
//
// Thin wrappers over lib/payments/payouts.ts. The owner and user always come
// from the session through resolveActor, never from the browser.

export type PayoutsActionResult<T> = { ok: true; data: T } | {
  ok: false;
  error: string;
};

/** A member-facing message for anything payouts throws. */
function payoutsFailure(
  err: unknown,
  fallback: string,
): { ok: false; error: string } {
  if (err instanceof PayoutsError) return { ok: false, error: err.message };
  console.error("[payouts]", err);
  reportError(err, { where: "stripe.payouts" });
  return { ok: false, error: fallback };
}

export async function payoutsSummaryAction(): Promise<
  PayoutsActionResult<PayoutsSummary>
> {
  const auth = await resolveActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  try {
    return { ok: true, data: await readOwnerPayouts(auth.actor) };
  } catch (err) {
    return payoutsFailure(err, "Could not load your payouts status.");
  }
}

/** Fresh from Stripe while onboarding is unfinished. For the open panel. */
export async function syncPayoutsStatusAction(): Promise<
  PayoutsActionResult<PayoutsStatus>
> {
  const auth = await resolveActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  try {
    return { ok: true, data: await syncOwnerPayoutsStatus(auth.actor) };
  } catch (err) {
    return payoutsFailure(err, "Could not load your payouts status.");
  }
}

export async function startPayoutOnboardingAction(
  country: string,
): Promise<PayoutsActionResult<{ url: string }>> {
  const auth = await resolveActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  try {
    return { ok: true, data: await startPayoutOnboarding(auth.actor, country) };
  } catch (err) {
    return payoutsFailure(err, "Could not start payout setup. Try again.");
  }
}

export async function continuePayoutOnboardingAction(): Promise<
  PayoutsActionResult<{ url: string }>
> {
  const auth = await resolveActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  try {
    return { ok: true, data: await continuePayoutOnboarding(auth.actor) };
  } catch (err) {
    return payoutsFailure(err, "Could not continue payout setup. Try again.");
  }
}

export async function openPayoutDashboardAction(): Promise<
  PayoutsActionResult<{ url: string }>
> {
  const auth = await resolveActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  try {
    return { ok: true, data: await openPayoutDashboard(auth.actor) };
  } catch (err) {
    return payoutsFailure(err, "Could not open Stripe. Try again.");
  }
}
