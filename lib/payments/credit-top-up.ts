import "server-only";

// Turns a succeeded top-up payment into credits. Shared by the Stripe webhook,
// which hears about payments as they happen, and the reconciliation job,
// which finds any the webhook missed. Both pass through credit_topup, so a
// payment seen by both is credited once.

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { centsToCredits } from "@/lib/money";
import type { TopUpPayment } from "./adapter";

export type TopUpOutcome =
  | { outcome: "credited"; transactionId: string }
  /** Seen before: a redelivery, or the reconciliation job got there first. */
  | { outcome: "already_credited"; transactionId: string }
  /**
   * The payment's metadata and the money received disagree. Nothing is
   * credited, and retrying would not change that, so the route still
   * answers 200 and the log line is what someone acts on.
   */
  | { outcome: "amount_mismatch"; paymentId: string }
  /**
   * The database refused or failed. The webhook answers 500 so Stripe
   * retries; the reconciliation job reports the reason.
   */
  | { outcome: "failed"; reason: string };

export async function creditTopUpPayment(
  event: TopUpPayment,
): Promise<TopUpOutcome> {
  // The metadata says what the payment was for; amount_received says what
  // arrived. They must agree to the credit, because metadata is only as good
  // as the code that wrote it.
  if (centsToCredits(event.amountReceivedCents) !== event.credits) {
    console.error("[stripe] TOP-UP AMOUNT MISMATCH, not credited", {
      paymentId: event.paymentId,
      ownerId: event.ownerId,
      credits: event.credits,
      amountReceivedCents: event.amountReceivedCents,
    });
    // The metadata was written by our own checkout code, so a mismatch is
    // our bug.
    reportError(new Error("Top-up amount does not match its metadata"), {
      where: "stripe.top_up_amount_mismatch",
      ownerId: event.ownerId,
    });
    return { outcome: "amount_mismatch", paymentId: event.paymentId };
  }

  const { data, error } = await adminClient()
    .rpc("credit_topup", {
      arg_owner_id: event.ownerId,
      arg_credits: event.credits,
      arg_external_reference: event.paymentId,
    })
    .single<{ transaction_id: string; credited: boolean }>();

  if (error || !data) {
    console.error("[stripe] credit_topup failed", {
      paymentId: event.paymentId,
      ownerId: event.ownerId,
      error,
    });
    reportError(error ?? new Error("credit_topup returned no row"), {
      where: "ledger.credit_topup",
      ownerId: event.ownerId,
    });
    return { outcome: "failed", reason: failureReason(error) };
  }

  return data.credited
    ? { outcome: "credited", transactionId: data.transaction_id }
    : { outcome: "already_credited", transactionId: data.transaction_id };
}

/** Why credit_topup refused, in words a person can act on. */
function failureReason(
  error: { code?: string; message?: string } | null,
): string {
  if (error?.code === "23503") return "the owner no longer exists";
  if (error?.message === "topup_reference_conflict") {
    return "the payment is already recorded for another owner or amount";
  }
  return error?.message ?? "credit_topup returned nothing";
}
