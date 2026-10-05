"use server";

import { resolveActor } from "@/lib/supabase/actor";
import {
  continuePayoutOnboarding,
  openPayoutDashboard,
  type PayoutsStatus,
  PayoutsError,
  readOwnerPayoutsStatus,
  startPayoutOnboarding,
} from "@/lib/payments/payouts";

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
  return { ok: false, error: fallback };
}

export async function payoutsStatusAction(): Promise<
  PayoutsActionResult<PayoutsStatus>
> {
  const auth = await resolveActor();
  if (!auth.ok) return { ok: false, error: auth.error };
  try {
    return { ok: true, data: await readOwnerPayoutsStatus(auth.actor) };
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
