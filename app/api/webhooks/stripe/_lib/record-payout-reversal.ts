// A transfer to a provider pulled back in Stripe, recorded as a reversal row
// against its payout, so the ledger and the Stripe balance agree again.
// Idempotent: a redelivered event records nothing new.

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import { CREDITS_PER_CENT } from "@/lib/money";
import type { PaymentEvent } from "@/lib/payments/adapter";

export type TransferReversal = Extract<
  PaymentEvent,
  { type: "provider_transfer_reversed" }
>;

export type ReversalOutcome =
  | { outcome: "reversal_recorded"; reversalId: string }
  | { outcome: "reversal_already_recorded" }
  /** Needs a human; the reason goes in the alert. */
  | { outcome: "reversal_not_recorded"; reason: string }
  /** The database failed. The route answers 500 so Stripe retries. */
  | { outcome: "failed" };

export async function recordPayoutReversalFromEvent(
  event: TransferReversal,
): Promise<ReversalOutcome> {
  const reversedCredits = event.amountReversedCents * CREDITS_PER_CENT;
  const { data, error } = await adminClient().rpc("reverse_payout", {
    arg_transfer_id: event.transferId,
    arg_reversed_credits: reversedCredits,
    arg_reason: "transfer reversed in Stripe",
  });

  if (error) {
    console.error("[stripe] reverse_payout failed", {
      transferId: event.transferId,
      error,
    });
    reportError(error, { where: "ledger.reverse_payout" });
    return { outcome: "failed" };
  }

  const row = (data as
    | { reversal_id: string; reversed_credits: number; created: boolean }[]
    | null)?.[0];

  if (!row) {
    return {
      outcome: "reversal_not_recorded",
      reason: "No Varis payout has this transfer, so the ledger is unchanged.",
    };
  }
  if (row.created) {
    return { outcome: "reversal_recorded", reversalId: row.reversal_id };
  }
  if (row.reversed_credits === reversedCredits) {
    return { outcome: "reversal_already_recorded" };
  }
  return {
    outcome: "reversal_not_recorded",
    reason: `The ledger already records an earlier reversal of ${
      row.reversed_credits / CREDITS_PER_CENT
    } cents; record the difference by hand.`,
  };
}
