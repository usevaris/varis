// The daily check that the ledger and Stripe agree about money in.
//
//   1. Every succeeded top-up in Stripe from the last two days has a topup
//      row. One the webhook missed is credited now, through the same
//      credit_topup, so it can't be credited twice.
//   2. Every topup row from the last two days has a succeeded payment behind
//      it, for the same owner and amount. One that doesn't is flagged: credits
//      exist that nobody paid for.
//   3. The platform's position against its Stripe balance. Equity below zero
//      means money owed to customers or providers is missing.
//
// Two days, so a daily run that is late, or skipped once, still overlaps the
// last one. Everything here is safe to run twice.

import { adminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/error-reporting";
import type { PaymentAdapter } from "@/lib/payments/adapter";
import { creditTopUpPayment } from "@/lib/payments/credit-top-up";

const WINDOW_MS = 2 * 24 * 60 * 60 * 1000;

export type PlatformPosition = {
  customer_credits_cents: number;
  provider_earnings_cents: number;
  liabilities_cents: number;
  equity_cents: number;
  fees_earned_cents: number;
  withdrawn_cents: number;
  withdrawable_cents: number;
};

export type FlaggedTopUp = {
  transactionId: string;
  ownerId: string;
  credits: number;
  externalReference: string;
  reason: string;
};

export type ReconciliationReport = {
  windowStart: string;
  paymentsChecked: number;
  /** Payments the webhook missed, credited by this run. */
  credited: { paymentId: string; ownerId: string; credits: number }[];
  /** Payments that could not be credited, with why. Need a human. */
  uncredited: { paymentId: string; reason: string }[];
  /** topup rows with no matching payment. Need a human. */
  flagged: FlaggedTopUp[];
  stripeBalanceCents: number;
  position: PlatformPosition;
};

export async function reconcileTopUps(
  adapter: PaymentAdapter,
  now: Date = new Date(),
): Promise<ReconciliationReport> {
  const admin = adminClient();
  const since = new Date(now.getTime() - WINDOW_MS);

  // 1. Payments without a row ----------------------------------------------

  const payments = await adapter.listSucceededTopUps(since);
  const paymentIds = payments.map((p) => p.paymentId);

  const recorded = new Set<string>();
  if (paymentIds.length > 0) {
    const { data, error } = await admin
      .from("transactions")
      .select("external_reference")
      .eq("transaction_type", "topup")
      .in("external_reference", paymentIds);
    if (error) throw error;
    for (const row of data) recorded.add(row.external_reference);
  }

  const credited: ReconciliationReport["credited"] = [];
  const uncredited: ReconciliationReport["uncredited"] = [];

  for (const payment of payments) {
    if (recorded.has(payment.paymentId)) continue;
    const result = await creditTopUpPayment(payment);
    if (result.outcome === "credited" || result.outcome === "already_credited") {
      credited.push({
        paymentId: payment.paymentId,
        ownerId: payment.ownerId,
        credits: payment.credits,
      });
      console.warn("[reconcile] credited a payment the webhook missed", {
        paymentId: payment.paymentId,
        ownerId: payment.ownerId,
        credits: payment.credits,
      });
    } else {
      uncredited.push({
        paymentId: payment.paymentId,
        reason: result.outcome === "failed" ? result.reason : result.outcome,
      });
    }
  }

  // 2. Rows without a payment ----------------------------------------------

  const { data: rows, error: rowsError } = await admin
    .from("transactions")
    .select("id, owner_id, credits, external_reference")
    .eq("transaction_type", "topup")
    .gte("created_at", since.toISOString());
  if (rowsError) throw rowsError;

  const seen = new Set(paymentIds);
  const flagged: FlaggedTopUp[] = [];

  for (const row of rows) {
    if (seen.has(row.external_reference)) {
      const payment = payments.find((p) => p.paymentId === row.external_reference)!;
      if (payment.ownerId !== row.owner_id || payment.credits !== row.credits) {
        flagged.push(flag(row, "the payment is for another owner or amount"));
      }
      continue;
    }
    // Paid just before the window opened, or not paid at all.
    const payment = await adapter.findTopUpPayment(row.external_reference);
    if (!payment) {
      flagged.push(flag(row, "no succeeded top-up payment has this reference"));
    } else if (payment.ownerId !== row.owner_id || payment.credits !== row.credits) {
      flagged.push(flag(row, "the payment is for another owner or amount"));
    }
  }

  for (const item of flagged) {
    console.error("[reconcile] TOP-UP WITH NO PAYMENT BEHIND IT", item);
    reportError(new Error(`Top-up with no payment behind it: ${item.reason}`), {
      where: "ledger.unbacked_top_up",
      ownerId: item.ownerId,
    });
  }

  // 3. The platform's position ---------------------------------------------

  const stripeBalanceCents = await adapter.platformBalanceCents();
  const { data: position, error: positionError } = await admin
    .rpc("platform_position", { arg_stripe_balance_cents: stripeBalanceCents })
    .single<PlatformPosition>();
  if (positionError || !position) {
    throw positionError ?? new Error("platform_position returned nothing");
  }

  console.info("[reconcile] platform position", {
    stripeBalanceCents,
    ...position,
  });

  return {
    windowStart: since.toISOString(),
    paymentsChecked: payments.length,
    credited,
    uncredited,
    flagged,
    stripeBalanceCents,
    position,
  };
}

function flag(
  row: { id: string; owner_id: string; credits: number; external_reference: string },
  reason: string,
): FlaggedTopUp {
  return {
    transactionId: row.id,
    ownerId: row.owner_id,
    credits: row.credits,
    externalReference: row.external_reference,
    reason,
  };
}
