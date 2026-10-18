// POST /api/webhooks/stripe/accounts
//
// Where Stripe reports changes to providers' payout accounts. They come
// through an event destination of their own, apart from /api/webhooks/stripe,
// because Accounts v2 sends "thin" events: a signed notice naming the account
// that changed, with no snapshot of it. So every notice is handled the same
// way. The account's status is read fresh from Stripe and stored, which also
// makes duplicates and events arriving out of order harmless.
//
// One more notice comes here: v1.payout.failed, a provider's payout to their
// bank failing. It changes nothing and emails PLATFORM_ALERT_EMAIL.
//
// Subscribe the destination to v2.core.account.updated,
// v2.core.account[requirements].updated,
// v2.core.account[configuration.recipient].capability_status_updated, and
// v1.payout.failed from connected accounts, and set its signing secret as
// STRIPE_ACCOUNT_WEBHOOK_SECRET.
//
// Stripe retries anything that is not a 2xx. So the answer is 500 only when a
// retry could help: Stripe or the database failed. An unsigned or tampered
// request gets 400 and changes nothing.

import { InvalidWebhookError } from "@/lib/payments/adapter";
import { reportError } from "@/lib/error-reporting";
import { paymentAdapter } from "@/lib/payments/stripe";
import { syncPayoutAccountStatus } from "@/lib/payments/payouts";
import { alertProviderPayoutEvent } from "../_lib/provider-payout-alert";

export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return Response.json({ error: "Missing signature" }, { status: 400 });
  }

  const rawBody = await request.text();

  let event;
  try {
    event = paymentAdapter().parsePayoutAccountEvent(rawBody, signature);
  } catch (err) {
    if (err instanceof InvalidWebhookError) {
      console.warn("[stripe] account webhook rejected", {
        message: err.message,
      });
      return Response.json({ error: "Invalid signature" }, { status: 400 });
    }
    throw err;
  }

  if (event.type === "ignored") {
    return Response.json({ received: true, outcome: "ignored" });
  }

  if (event.type === "provider_payout_failed") {
    // 200 either way: a retry can't make an email more likely to send.
    const { outcome } = await alertProviderPayoutEvent(event);
    return Response.json({ received: true, outcome });
  }

  try {
    const status = await syncPayoutAccountStatus(event.accountId);
    console.info("[stripe] payout account synced", {
      accountId: event.accountId,
      status,
    });
    return Response.json({ received: true, outcome: "synced", status });
  } catch (err) {
    console.error("[stripe] payout account sync failed", {
      accountId: event.accountId,
      err,
    });
    reportError(err, { where: "stripe.sync_payout_account" });
    return Response.json({ error: "Could not sync" }, { status: 500 });
  }
}
