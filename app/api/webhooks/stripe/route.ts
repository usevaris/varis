// POST /api/webhooks/stripe
//
// Where Stripe says a payment succeeded. The only way a top-up becomes
// credits: the dashboard, the funding page, and the reconciliation job all
// end in credit_topup, and this is its main caller.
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
import { creditTopUpFromEvent } from "./_lib/credit-top-up";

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

  const result = await creditTopUpFromEvent(event);

  if (result.outcome === "failed") {
    return Response.json({ error: "Could not credit" }, { status: 500 });
  }

  if (result.outcome === "credited") {
    console.info("[stripe] top-up credited", result);
  }

  return Response.json({ received: true, outcome: result.outcome });
}
