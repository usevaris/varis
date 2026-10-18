// POST /api/webhooks/stripe
//
// Where Stripe reports money moving. Two kinds matter:
//
//   payment_intent.succeeded   a top-up arrived. The only way a top-up
//                              becomes credits: the dashboard, the funding
//                              page, and the reconciliation job all end in
//                              credit_topup, and this is its main caller.
//   payout.paid, payout.failed money left the platform's balance for the
//                              Ojehs bank, or came back. Recorded so
//                              platform_position knows what was withdrawn.
//
//   transfer.reversed          a transfer to a provider was pulled back in
//                              the Stripe dashboard. Recorded as a reversal
//                              row against its payout; emails
//                              PLATFORM_ALERT_EMAIL only when it can't be.
//
// A provider's failed bank payout arrives at /api/webhooks/stripe/accounts.
// A failed transfer has no event: Stripe refuses it during the API call, and
// the transfer job records it there.
//
// Stripe signs every request. The adapter verifies the signature on the raw
// body, so the body is read as text and never parsed before that. An
// unsigned or tampered request gets 400 and changes nothing.
//
// Stripe retries anything that is not a 2xx, for up to three days. So the
// answer is 500 only when a retry could help: the database failed. Everything
// else, including a payment already credited, is 200.

import { InvalidWebhookError } from "@/lib/payments/adapter";
import { reportError } from "@/lib/error-reporting";
import { paymentAdapter } from "@/lib/payments/stripe";
import { creditTopUpPayment } from "@/lib/payments/credit-top-up";
import { recordPlatformPayoutFromEvent } from "./_lib/record-platform-payout";
import { alertProviderPayoutEvent } from "./_lib/provider-payout-alert";
import { recordPayoutReversalFromEvent } from "./_lib/record-payout-reversal";

export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return Response.json({ error: "Missing signature" }, { status: 400 });
  }

  const rawBody = await request.text();

  let event;
  try {
    event = paymentAdapter().parseWebhookEvent(rawBody, signature);
  } catch (err) {
    if (err instanceof InvalidWebhookError) {
      console.warn("[stripe] webhook rejected", { message: err.message });
      return Response.json({ error: "Invalid signature" }, { status: 400 });
    }
    throw err;
  }

  if (event.type === "ignored") {
    return Response.json({ received: true, outcome: "ignored" });
  }

  if (event.type === "provider_transfer_reversed") {
    const reversal = await recordPayoutReversalFromEvent(event);
    if (reversal.outcome === "failed") {
      return Response.json({ error: "Could not record" }, { status: 500 });
    }
    if (reversal.outcome === "reversal_not_recorded") {
      // 200: a retry can't record it, and the alert asks a human to.
      // Reported too: the ledger and Stripe now disagree.
      reportError(new Error(reversal.reason), {
        where: "ledger.reversal_not_recorded",
      });
      await alertProviderPayoutEvent(event, reversal.reason);
    } else if (reversal.outcome === "reversal_recorded") {
      console.info("[stripe] recorded", { type: event.type, ...reversal });
    }
    return Response.json({ received: true, outcome: reversal.outcome });
  }

  const result = event.type === "top_up_succeeded"
    ? await creditTopUpPayment(event)
    : await recordPlatformPayoutFromEvent(event);

  if (result.outcome === "failed") {
    return Response.json({ error: "Could not record" }, { status: 500 });
  }

  if (result.outcome === "credited" || result.outcome === "payout_recorded") {
    console.info("[stripe] recorded", { type: event.type, ...result });
  }

  return Response.json({ received: true, outcome: result.outcome });
}
