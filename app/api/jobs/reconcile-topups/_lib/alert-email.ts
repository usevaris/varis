// The email the reconciliation job sends when money doesn't add up.
//
// Sent only when something needs a human: equity below zero, a top-up row with
// no payment behind it, or a payment that couldn't be credited. A quiet day
// sends nothing. It always states the day's withdrawable amount, since that
// is the number acted on.

import { centsToCredits, formatCredits } from "@/lib/money";
import type { Email } from "@/lib/email/resend";
import type { ReconciliationReport } from "./reconcile-top-ups";

export const ALERT_FROM = "Varis alerts <alerts@m.usevaris.com>";

export function needsAttention(report: ReconciliationReport): boolean {
  return report.position.equity_credits < 0 ||
    report.flagged.length > 0 ||
    report.uncredited.length > 0;
}

// The Stripe balance is in cents, as Stripe reports it; the position is in
// credits.
const dollars = (cents: number) => formatCredits(centsToCredits(cents));

export function reconciliationAlertEmail(
  report: ReconciliationReport,
  to: string,
  day: string,
): Email {
  const p = report.position;
  const lines: string[] = [];

  if (p.equity_credits < 0) {
    lines.push(
      `Equity is ${formatCredits(p.equity_credits)}. Stripe holds ${
        dollars(report.stripeBalanceCents)
      } but owes ${formatCredits(p.liabilities_credits)} to customers and providers. ` +
        `Money owed to them is missing; fund the gap from your own money.`,
    );
  }
  for (const item of report.flagged) {
    lines.push(
      `Top-up ${item.transactionId} credits ${item.credits} to ${item.ownerId}, ` +
        `but ${item.reason} (${item.externalReference}).`,
    );
  }
  for (const item of report.uncredited) {
    lines.push(`Payment ${item.paymentId} was not credited: ${item.reason}.`);
  }

  const figures = [
    `Stripe balance: ${dollars(report.stripeBalanceCents)}`,
    `Owed to customers: ${formatCredits(p.customer_credits)}`,
    `Owed to providers: ${formatCredits(p.provider_earnings_credits)}`,
    `Equity: ${formatCredits(p.equity_credits)}`,
    `Fees earned: ${formatCredits(p.fees_earned_credits)}`,
    `Withdrawn: ${formatCredits(p.withdrawn_credits)}`,
    `Withdrawable today: ${formatCredits(p.withdrawable_credits)}`,
  ];

  const text = [...lines, "", ...figures].join("\n");
  const escape = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

  return {
    from: ALERT_FROM,
    to,
    subject: `Varis reconciliation needs attention (${day})`,
    text,
    html: [
      ...lines.map((l) => `<p>${escape(l)}</p>`),
      `<ul>${figures.map((f) => `<li>${escape(f)}</li>`).join("")}</ul>`,
    ].join("\n"),
    // A cron delivered twice mails once.
    idempotencyKey: `reconcile-topups-${day}`,
  };
}
