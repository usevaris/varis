// The monthly transfer job, as the route runs it after accepting the call:
// pay every eligible owner, log the outcome, and alert a human when a run
// needs one. The payout logic itself is in ./run-provider-transfers.ts.

import { reportError } from "@/lib/error-reporting";
import { paymentAdapter } from "@/lib/payments/stripe";
import { queuePlatformAlert } from "@/lib/email/platform-alert";
import { transferAlertEmail, transferRunNeedsAttention } from "./alert-email";
import { runProviderTransfers, type TransferRunReport } from "./run-provider-transfers";

export type TransferJobOutcome = { report: TransferRunReport; alerted: boolean };

/** Runs the transfers once. Throws only when the run itself crashes. */
export async function runTransferJob(): Promise<TransferJobOutcome> {
  const report = await runProviderTransfers(paymentAdapter());

  console.info("[transfers] run summary", runSummary(report));
  for (const item of report.failed) console.error("[transfers] TRANSFER REFUSED", item);
  // OUTCOME UNKNOWN is reported by runProviderTransfers. A refused transfer
  // is usually the provider's account, so it gets the email only.
  for (const item of report.errors) console.error("[transfers] OUTCOME UNKNOWN", item);
  if (report.insufficientBalance) {
    console.error("[transfers] BALANCE TOO LOW, NOTHING MOVED", report.insufficientBalance);
    reportError(new Error("Platform balance too low for the monthly transfers"), {
      where: "transfers.balance_too_low",
    });
  }

  const alerted = transferRunNeedsAttention(report)
    ? await queuePlatformAlert((to) => transferAlertEmail(report, to), "transfers")
    : false;

  return { report, alerted };
}

/** One structured line: counts and totals, skipped owners grouped by reason. */
export function runSummary(report: TransferRunReport) {
  const skippedByReason: Record<string, number> = {};
  for (const item of report.skipped) {
    skippedByReason[item.reason] = (skippedByReason[item.reason] ?? 0) + 1;
  }
  return {
    period: report.period,
    cutoff: report.cutoff,
    paidCount: report.paid.length,
    paidTotalCents: report.paidTotalCents,
    skippedByReason,
    alreadyDone: report.alreadyDone.length,
    failed: report.failed.length,
    errors: report.errors.length,
    insufficientBalance: report.insufficientBalance,
  };
}
