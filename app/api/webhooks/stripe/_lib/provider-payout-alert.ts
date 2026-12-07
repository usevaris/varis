// Emails PLATFORM_ALERT_EMAIL about a provider's money after it left Varis:
// a bank payout that failed, or a transfer someone reversed in Stripe.
//
// A failed bank payout changes nothing in the ledger: the money is back in
// the provider's Stripe balance, where Stripe retries it once they fix their
// bank details. A reversal is recorded by record-payout-reversal.ts; this
// mails only when it couldn't be, with why.

import { centsToCredits, formatCredits } from "@/lib/money";
import type { Email } from "@/lib/email/resend";
import { queuePlatformAlert } from "@/lib/email/platform-alert";
import type { PaymentEvent, PayoutAccountEvent } from "@/lib/payments/adapter";
import { ALERT_FROM } from "@/app/api/jobs/reconcile-topups/_lib/alert-email";

type ProviderMoneyEvent =
  | Extract<PaymentEvent, { type: "provider_transfer_reversed" }>
  | Extract<PayoutAccountEvent, { type: "provider_payout_failed" }>;

const dollars = (cents: number) => formatCredits(centsToCredits(cents));

export function providerPayoutAlertEmail(
  event: ProviderMoneyEvent,
  to: string,
  detail?: string,
): Email {
  const text = event.type === "provider_payout_failed"
    ? `Stripe could not pay ${event.accountId}'s bank: payout ${event.payoutId} ` +
      `failed. Its amount and reason are on the payout in the Stripe ` +
      `dashboard. The money is back in their Stripe balance, and the ledger ` +
      `is unchanged. Stripe has disabled that bank account; the provider must ` +
      `update it in their Express Dashboard, and Stripe retries at the next ` +
      `daily payout.`
    : `Transfer ${event.transferId} to ${event.accountId} was reversed: ` +
      `${dollars(event.amountReversedCents)} of ${dollars(event.amountCents)}. ` +
      (detail ?? "Record the reversal by hand.");

  const subject = event.type === "provider_payout_failed"
    ? `Varis: a provider's bank payout failed (${event.accountId})`
    : `Varis: a provider transfer was reversed (${event.transferId})`;

  const escape = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

  return {
    from: ALERT_FROM,
    to,
    subject,
    text,
    html: `<p>${escape(text)}</p>`,
    // A redelivered event mails once.
    idempotencyKey: `stripe-event-${event.eventId}`,
  };
}

/** Logs the event and mails the alert. Never throws. */
export async function alertProviderPayoutEvent(
  event: ProviderMoneyEvent,
  detail?: string,
): Promise<{ outcome: "alerted" | "alert_not_sent" }> {
  console.error(
    event.type === "provider_payout_failed"
      ? "[stripe] PROVIDER BANK PAYOUT FAILED"
      : "[stripe] PROVIDER TRANSFER REVERSED",
    { ...event, detail },
  );

  // Queued like every email, so a Resend outage delays the alert rather than
  // losing it (lib/email/queue.ts).
  const queued = await queuePlatformAlert(
    (to) => providerPayoutAlertEmail(event, to, detail),
    "stripe",
  );
  return { outcome: queued ? "alerted" : "alert_not_sent" };
}
