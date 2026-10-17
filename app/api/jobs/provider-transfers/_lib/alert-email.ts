// The email the transfer job sends when a run needs a human, through the
// same sender and address as the reconciliation alert.
//
// Sent when the platform's available balance couldn't cover the run (nothing
// moved), when Stripe refused a transfer (that payout rolls over a month),
// or when an outcome is unknown (that payout stays held until the next run,
// which you can trigger by hand). A clean run sends nothing.

import { centsToCredits, formatCredits } from "@/lib/money";
import type { Email } from "@/lib/email/resend";
import { ALERT_FROM } from "@/app/api/jobs/reconcile-topups/_lib/alert-email";
import type { TransferRunReport } from "./run-provider-transfers";

export function transferRunNeedsAttention(report: TransferRunReport): boolean {
  return report.insufficientBalance !== null ||
    report.failed.length > 0 ||
    report.errors.length > 0;
}

const dollars = (cents: number) => formatCredits(centsToCredits(cents));

export function transferAlertEmail(report: TransferRunReport, to: string): Email {
  const lines: string[] = [];

  if (report.insufficientBalance) {
    const { availableCents, requiredCents } = report.insufficientBalance;
    lines.push(
      `Nothing was transferred. The run needs ${dollars(requiredCents)}, but ` +
        `only ${dollars(availableCents)} is available in Stripe. Add funds or ` +
        `wait for pending funds to clear, then trigger the job again.`,
    );
  }
  for (const item of report.failed) {
    lines.push(
      `Stripe refused payout ${item.payoutId} to ${item.ownerId}: ${item.reason}. ` +
        `Its earnings roll over to next month.`,
    );
  }
  for (const item of report.errors) {
    lines.push(
      `Payout ${item.payoutId ?? "(not recorded)"} to ${item.ownerId} has an ` +
        `unknown outcome: ${item.message}. It stays held; rerun the job to retry it.`,
    );
  }

  const figures = [
    `Period: ${report.period.slice(0, 7)}`,
    `Paid: ${report.paid.length}, ${dollars(report.paidTotalCents)}`,
    `Skipped: ${report.skipped.length}`,
  ];

  const text = [...lines, "", ...figures].join("\n");
  const escape = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

  return {
    from: ALERT_FROM,
    to,
    subject: `Varis transfers need attention (${report.period.slice(0, 7)})`,
    text,
    html: [
      ...lines.map((l) => `<p>${escape(l)}</p>`),
      `<ul>${figures.map((f) => `<li>${escape(f)}</li>`).join("")}</ul>`,
    ].join("\n"),
    // A rerun the same day mails once; a later one, after a fix, mails again.
    idempotencyKey: `provider-transfers-${report.runStartedAt.slice(0, 10)}-${
      report.paid.length
    }-${report.failed.length}-${report.errors.length}`,
  };
}
