// What the Stripe webhook does with an event the adapter has already
// verified and read. Separate from the route so it can be tested without a
// signed request.

import { adminClient } from "@/lib/supabase/admin";
import { centsToCredits } from "@/lib/money";
import type { PaymentEvent } from "@/lib/payments/adapter";

export type TopUpOutcome =
  | { outcome: "credited"; transactionId: string }
  /** Seen before: a redelivery, or the reconciliation job got there first. */
  | { outcome: "already_credited"; transactionId: string }
  | { outcome: "ignored"; reason: string }
  /**
   * The payment's metadata and the money received disagree. Nothing is
   * credited, and retrying would not change that, so the route still
   * answers 200 and the log line is what someone acts on.
   */
  | { outcome: "amount_mismatch"; paymentId: string }
  /** The database failed. The route answers 500 so Stripe retries. */
  | { outcome: "failed" };

export async function creditTopUpFromEvent(
  event: PaymentEvent,
): Promise<TopUpOutcome> {
  if (event.type === "ignored") {
    return { outcome: "ignored", reason: event.reason };
  }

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
    return { outcome: "failed" };
  }

  return data.credited
    ? { outcome: "credited", transactionId: data.transaction_id }
    : { outcome: "already_credited", transactionId: data.transaction_id };
}
