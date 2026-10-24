// A payout from the platform's Stripe balance to the Ojehs bank account,
// recorded so platform_position knows how much of the earned fees has
// already been taken. Idempotent: a redelivered event records nothing new.

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import type { PaymentEvent } from "@/lib/payments/adapter";
import { centsToCredits } from "@/lib/money";

export type PlatformPayout = Extract<PaymentEvent, { type: "platform_payout" }>;

export type PayoutOutcome =
  | { outcome: "payout_recorded" }
  | { outcome: "payout_already_recorded" }
  /** The database failed. The route answers 500 so Stripe retries. */
  | { outcome: "failed" };

export async function recordPlatformPayoutFromEvent(
  event: PlatformPayout,
): Promise<PayoutOutcome> {
  const { data, error } = await adminClient().rpc("record_platform_payout", {
    arg_stripe_payout_id: event.payoutId,
    arg_kind: event.outcome,
    arg_amount_credits: centsToCredits(event.amountCents),
    arg_occurred_at: event.occurredAt.toISOString(),
  });

  if (error) {
    console.error("[stripe] record_platform_payout failed", {
      payoutId: event.payoutId,
      outcome: event.outcome,
      error,
    });
    reportError(error, { where: "ledger.record_platform_payout" });
    return { outcome: "failed" };
  }

  return data === true
    ? { outcome: "payout_recorded" }
    : { outcome: "payout_already_recorded" };
}
