// The daily reconciliation job, as the route runs it after accepting the
// call: compare Stripe with the ledger, log the outcome, and alert a human
// when money doesn't add up. The checks themselves are in
// ./reconcile-top-ups.ts.

import { paymentAdapter } from "@/lib/payments/stripe";
import { queuePlatformAlert } from "@/lib/email/platform-alert";
import { needsAttention, reconciliationAlertEmail } from "./alert-email";
import { reconcileTopUps, type ReconciliationReport } from "./reconcile-top-ups";

export type ReconcileJobOutcome = { report: ReconciliationReport; alerted: boolean };

/** Runs the reconciliation once. Throws only when the run itself crashes. */
export async function runReconcileJob(): Promise<ReconcileJobOutcome> {
  const report = await reconcileTopUps(paymentAdapter());

  console.info("[reconcile] run summary", {
    credited: report.credited.length,
    flagged: report.flagged.length,
    uncredited: report.uncredited.length,
    equityCredits: report.position.equity_credits,
    withdrawableCredits: report.position.withdrawable_credits,
  });

  const day = new Date().toISOString().slice(0, 10);
  const alerted = needsAttention(report)
    ? await queuePlatformAlert((to) => reconciliationAlertEmail(report, to, day), "reconcile")
    : false;

  return { report, alerted };
}
