import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import type { Actor } from "@/lib/supabase/actor";
import { VARIS_APP_URL } from "@/lib/constants";
import { centsToCredits, topUpAmountError } from "@/lib/money";
import type { ChargeSavedCardResult, SavedCard } from "./adapter";
import { paymentAdapter } from "./stripe";

// Top-ups from the dashboard, for a signed-in member acting for their owner.
//
// The actor comes from resolveActor, never from the browser, so the owner and
// the user are proven. Every Stripe customer ID used here comes from
// private.owner_configs through functions that check that membership again.
//
// Nothing here credits a balance. M2's webhook does, once Stripe confirms the
// money arrived, for both Checkout and one-click payments alike.

/** A problem the member can fix, with a message written for them. */
export class TopUpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TopUpError";
  }
}

/** Where Checkout returns the member, with the outcome for a toast. */
const RETURN_URLS = {
  successUrl: `${VARIS_APP_URL}/dashboard?topup=success`,
  cancelUrl: `${VARIS_APP_URL}/dashboard?topup=cancelled`,
};

export async function listOwnerSavedCards(actor: Actor): Promise<SavedCard[]> {
  const customerId = await ownerStripeCustomerId(actor);
  if (!customerId) return [];
  return paymentAdapter().listSavedCards(customerId);
}

export async function removeOwnerSavedCard(
  actor: Actor,
  cardId: string,
): Promise<void> {
  const customerId = await ownerStripeCustomerId(actor);
  if (!customerId) throw new TopUpError("That card is not saved here.");
  await paymentAdapter().removeSavedCard(customerId, cardId);
}

/**
 * A Checkout page for this amount, on the owner's Stripe customer so the
 * member can save the card. Creates the customer on the owner's first
 * top-up.
 */
export async function startTopUpCheckout(
  actor: Actor,
  amountCents: number,
): Promise<{ url: string }> {
  assertTopUpAmount(amountCents);
  const customerId = await ensureOwnerStripeCustomer(actor);
  return paymentAdapter().createTopUpCheckout({
    amountCents,
    purpose: purposeFor(actor, amountCents),
    customerId,
    ...RETURN_URLS,
  });
}

/**
 * Charges a saved card in one click. When the bank wants 3D Secure, which
 * this page cannot run, it returns a Checkout page for the same amount
 * instead, and nothing was charged.
 */
export async function chargeOwnerSavedCard(
  actor: Actor,
  args: { cardId: string; amountCents: number; idempotencyKey: string },
): Promise<
  | Exclude<ChargeSavedCardResult, { status: "requires_action" }>
  | { status: "checkout"; url: string }
> {
  assertTopUpAmount(args.amountCents);
  const customerId = await ownerStripeCustomerId(actor);
  if (!customerId) throw new TopUpError("That card is not saved here.");

  const result = await paymentAdapter().chargeSavedCard({
    amountCents: args.amountCents,
    purpose: purposeFor(actor, args.amountCents),
    customerId,
    cardId: args.cardId,
    idempotencyKey: args.idempotencyKey,
  });

  if (result.status !== "requires_action") return result;

  const checkout = await paymentAdapter().createTopUpCheckout({
    amountCents: args.amountCents,
    purpose: purposeFor(actor, args.amountCents),
    customerId,
    ...RETURN_URLS,
  });
  return { status: "checkout", url: checkout.url };
}

function assertTopUpAmount(amountCents: number) {
  const error = topUpAmountError(amountCents);
  if (error) throw new TopUpError(error);
}

function purposeFor(actor: Actor, amountCents: number) {
  return {
    ownerId: actor.ownerId,
    credits: centsToCredits(amountCents),
    userId: actor.userId,
  };
}

async function ownerStripeCustomerId(actor: Actor): Promise<string | null> {
  const { data, error } = await adminClient().rpc("owner_stripe_customer_id", {
    arg_owner_id: actor.ownerId,
    arg_user_id: actor.userId,
  });
  if (error) throw error;
  return (data as string | null) ?? null;
}

/**
 * The owner's Stripe customer, created on first use. If two first top-ups
 * race, both create (Stripe's idempotency key usually makes it the same
 * customer), and the database keeps whichever it saw first.
 */
async function ensureOwnerStripeCustomer(actor: Actor): Promise<string> {
  const existing = await ownerStripeCustomerId(actor);
  if (existing) return existing;

  const admin = adminClient();
  const { data: owner, error: ownerError } = await admin
    .from("owners")
    .select("name")
    .eq("id", actor.ownerId)
    .single<{ name: string }>();
  if (ownerError) throw ownerError;

  const created = await paymentAdapter().createCustomer({
    ownerId: actor.ownerId,
    ownerName: owner.name,
  });

  const { data, error } = await admin.rpc("set_owner_stripe_customer_id", {
    arg_owner_id: actor.ownerId,
    arg_user_id: actor.userId,
    arg_stripe_customer_id: created,
  });
  if (error) throw error;
  return data as string;
}
