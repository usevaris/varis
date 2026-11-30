import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import type { Actor } from "@/lib/supabase/actor";
import { VARIS_APP_URL } from "@/lib/constants";
import type { PayoutAccountStatus } from "./adapter";
import { isPayoutCountry } from "./payout-countries";
import { payoutCutoff } from "./payout-rules";
import { paymentAdapter } from "./stripe";

// Provider payout accounts (M5), for a signed-in member acting for their
// owner.
//
// The actor comes from resolveActor, never from the browser, so the owner and
// the user are proven. Every connected account ID used here comes from
// private.owner_configs through functions that check that membership again.
//
// Onboarding and transfers are separate builds: this only gets a provider
// verified. Earnings accrue from the first paid invocation either way, and
// the monthly transfer job (app/api/jobs/provider-transfers) pays them.

export type PayoutsStatus = "not_started" | PayoutAccountStatus;

/** A problem the member can fix, with a message written for them. */
export class PayoutsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayoutsError";
  }
}

/**
 * Where Stripe sends a provider back to. The return URL reopens the earnings
 * panel on the dashboard. The refresh route makes a fresh link, because each
 * one works once and expires within minutes.
 */
const ONBOARDING_URLS = {
  refreshUrl: `${VARIS_APP_URL}/a/dashboard/payouts/refresh`,
  returnUrl: `${VARIS_APP_URL}/a/dashboard?panel=earnings`,
};

/**
 * The owner's payouts status as stored, what is transferable now, and their
 * last payout, for the dashboard and the earnings panel. No call to Stripe.
 */
export type PayoutsSummary = {
  status: PayoutsStatus;
  /** Old enough to transfer and not yet paid, in whole cents of credits. */
  transferableCredits: number;
  lastPayout: {
    credits: number;
    /** hold while its transfer is in flight. */
    status: "hold" | "settled" | "failed";
    /** When it settled or failed, or was recorded while on hold. */
    at: string;
  } | null;
};

export async function readOwnerPayouts(actor: Actor): Promise<PayoutsSummary> {
  const { status, transferableCredits, lastPayout } = await ownerPayoutAccount(actor);
  return { status, transferableCredits, lastPayout };
}

/**
 * The owner's payouts status, read from Stripe and stored while onboarding
 * is unfinished, so a provider returning from onboarding sees where they
 * stand without waiting for the webhook.
 */
export async function syncOwnerPayoutsStatus(
  actor: Actor,
): Promise<PayoutsStatus> {
  const account = await ownerPayoutAccount(actor);
  if (!account.stripeAccountId || account.status === "verified") {
    return account.status;
  }
  return syncPayoutAccountStatus(account.stripeAccountId);
}

/**
 * Creates the owner's payout account in a supported country, then returns a
 * link into Stripe's onboarding. An owner that already has an account gets a
 * link for that one, whatever the country.
 */
export async function startPayoutOnboarding(
  actor: Actor,
  country: string,
): Promise<{ url: string }> {
  if (!isPayoutCountry(country)) {
    throw new PayoutsError(
      "Payouts aren't available in that country yet. Your earnings keep accruing.",
    );
  }

  const existing = await ownerPayoutAccount(actor);
  const accountId = existing.stripeAccountId ??
    await createOwnerPayoutAccount(actor, country);

  return paymentAdapter().createPayoutOnboardingLink({
    accountId,
    ...ONBOARDING_URLS,
  });
}

/**
 * A fresh onboarding link for an owner that has started. For the refresh
 * route and the "Continue setup" button alike.
 */
export async function continuePayoutOnboarding(
  actor: Actor,
): Promise<{ url: string }> {
  const { stripeAccountId } = await ownerPayoutAccount(actor);
  if (!stripeAccountId) {
    throw new PayoutsError("Choose your country to set up payouts.");
  }
  return paymentAdapter().createPayoutOnboardingLink({
    accountId: stripeAccountId,
    ...ONBOARDING_URLS,
  });
}

/** A sign-in to Stripe's Express Dashboard, once the owner is verified. */
export async function openPayoutDashboard(
  actor: Actor,
): Promise<{ url: string }> {
  const { stripeAccountId, status } = await ownerPayoutAccount(actor);
  if (!stripeAccountId || status !== "verified") {
    throw new PayoutsError("Finish setting up payouts first.");
  }
  return paymentAdapter().createPayoutDashboardLink(stripeAccountId);
}

/**
 * Reads an account from Stripe and stores what Varis keeps of it: the status,
 * and the country the transfer job checks. Returns the status, for the
 * earnings panel; the webhook ignores it. An account Varis never recorded
 * changes nothing.
 *
 * Once verified, the account is set to daily payouts to its bank, so a
 * monthly transfer reaches the bank within days. Stripe only takes the
 * setting on an account that can be paid out, so it is set here rather than
 * at creation; repeating it on later syncs is harmless.
 */
export async function syncPayoutAccountStatus(
  stripeAccountId: string,
): Promise<PayoutAccountStatus> {
  const adapter = paymentAdapter();
  const admin = adminClient();
  const { status, country } = await adapter.readPayoutAccount(stripeAccountId);

  const { data: ownerId, error } = await admin.rpc("set_payouts_status", {
    arg_stripe_account_id: stripeAccountId,
    arg_payouts_status: status,
    arg_payout_country: country,
  });
  if (error) throw error;
  if (!ownerId) return status;

  if (status === "verified") {
    await adapter.setDailyPayoutSchedule(stripeAccountId);
  }

  return status;
}

async function ownerPayoutAccount(
  actor: Actor,
): Promise<PayoutsSummary & { stripeAccountId: string | null }> {
  const { data, error } = await adminClient()
    .rpc("owner_payout_account", {
      arg_owner_id: actor.ownerId,
      arg_user_id: actor.userId,
      arg_cutoff: payoutCutoff(new Date()).toISOString(),
    })
    .single<{
      stripe_account_id: string | null;
      payouts_status: PayoutsStatus;
      transferable_credits: number;
      last_payout_credits: number | null;
      last_payout_status: "hold" | "settled" | "failed" | null;
      last_payout_at: string | null;
    }>();
  if (error) throw error;
  return {
    stripeAccountId: data.stripe_account_id,
    status: data.payouts_status,
    transferableCredits: data.transferable_credits,
    lastPayout: data.last_payout_status && data.last_payout_credits !== null &&
        data.last_payout_at
      ? {
        credits: data.last_payout_credits,
        status: data.last_payout_status,
        at: data.last_payout_at,
      }
      : null,
  };
}

/**
 * Creates the account in Stripe and records it. If two first onboardings
 * race, both create (the idempotency key usually makes it the same account),
 * and the database keeps whichever it saw first.
 */
async function createOwnerPayoutAccount(
  actor: Actor,
  country: string,
): Promise<string> {
  const admin = adminClient();
  const [owner, user] = await Promise.all([
    admin.from("owners").select("name").eq("id", actor.ownerId)
      .single<{ name: string }>(),
    admin.from("users").select("email").eq("id", actor.userId)
      .single<{ email: string }>(),
  ]);
  if (owner.error) throw owner.error;
  if (user.error) throw user.error;

  // The member who starts onboarding is Stripe's contact for the account.
  const created = await paymentAdapter().createPayoutAccount({
    ownerId: actor.ownerId,
    ownerName: owner.data.name,
    country,
    contactEmail: user.data.email,
  });

  const { data, error } = await admin.rpc("set_owner_stripe_account_id", {
    arg_owner_id: actor.ownerId,
    arg_user_id: actor.userId,
    arg_stripe_account_id: created,
  });
  if (error) throw error;
  return data as string;
}
