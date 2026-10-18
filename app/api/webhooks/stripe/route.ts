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
// And one about a provider's money after it left Varis, which changes
// nothing and emails PLATFORM_ALERT_EMAIL:
//
//   transfer.reversed          a transfer to a provider was reversed in the
//                              Stripe dashboard.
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
import { paymentAdapter } from "@/lib/payments/stripe";
import { creditTopUpPayment } from "@/lib/payments/credit-top-up";
import { recordPlatformPayoutFromEvent } from "./_lib/record-platform-payout";
import { alertProviderPayoutEvent } from "./_lib/provider-payout-alert";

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
    // 200 either way: a retry can't make an email more likely to send.
    const { outcome } = await alertProviderPayoutEvent(event);
    return Response.json({ received: true, outcome });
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
