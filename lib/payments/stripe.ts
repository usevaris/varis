import "server-only";
import Stripe from "stripe";
import {
  type CardBrand,
  CardNotFoundError,
  InvalidWebhookError,
  type PaymentEvent,
  type PayoutAccountEvent,
  type PayoutAccountStatus,
  type TopUpPayment,
  type ChargeSavedCardResult,
  type PaymentAdapter,
  type SavedCard,
  type TopUpPurpose,
} from "./adapter";

// The only file that speaks Stripe. Everything it returns is in adapter.ts
// terms, so no Stripe type leaves lib/payments.
//
// Top-ups are card-only. Cards settle at once and are what the modal lists,
// so a payment method saved in Checkout is always one the dashboard can show
// and charge again.
//
// Provider payout accounts use Accounts v2: a recipient account, which can
// receive transfers from the platform's balance, with the Express Dashboard.
// Stripe now treats v1's type=express as legacy. Varis collects every
// payment itself and transfers earnings monthly (separate charges and
// transfers), so the account never takes payments of its own.

/** What the payment is for, on every statement and receipt. */
const TOP_UP_PRODUCT_NAME = "Varis credits";

/**
 * Wraps a Stripe client. Tests pass a fake; the app uses paymentAdapter().
 */
export function createStripePaymentAdapter(
  stripe: Stripe,
  webhookSecret: string | undefined = process.env.STRIPE_WEBHOOK_SECRET,
  accountWebhookSecret: string | undefined =
    process.env.STRIPE_ACCOUNT_WEBHOOK_SECRET,
): PaymentAdapter {
  /** The card, only if it is saved on this customer. */
  async function ownedCard(customerId: string, cardId: string) {
    let card: Stripe.PaymentMethod;
    try {
      card = await stripe.paymentMethods.retrieve(cardId);
    } catch (err) {
      if (err instanceof Stripe.errors.StripeInvalidRequestError) {
        throw new CardNotFoundError();
      }
      throw err;
    }
    const owner = typeof card.customer === "string"
      ? card.customer
      : card.customer?.id;
    if (owner !== customerId || card.type !== "card") {
      throw new CardNotFoundError();
    }
    return card;
  }

  return {
    parseWebhookEvent(rawBody, signature): PaymentEvent {
      if (!webhookSecret) throw new Error("STRIPE_WEBHOOK_SECRET is not set");

      let event: Stripe.Event;
      try {
        event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
      } catch (err) {
        throw new InvalidWebhookError(
          err instanceof Error ? err.message : "Invalid signature",
        );
      }

      if (event.type === "transfer.reversed") {
        const transfer = event.data.object;
        const destination = typeof transfer.destination === "string"
          ? transfer.destination
          : transfer.destination?.id ?? "unknown";
        return {
          type: "provider_transfer_reversed",
          eventId: event.id,
          transferId: transfer.id,
          accountId: destination,
          amountCents: transfer.amount,
          amountReversedCents: transfer.amount_reversed,
        };
      }

      if (event.type === "payout.paid" || event.type === "payout.failed") {
        // A connected provider's payout is theirs, not the platform's. Their
        // failures arrive through parsePayoutAccountEvent.
        if (event.account) {
          return {
            type: "ignored",
            reason: `payout on connected account ${event.account}`,
          };
        }
        const payout = event.data.object;
        if (payout.currency !== "usd" || payout.amount <= 0) {
          return {
            type: "ignored",
            reason: `${payout.id} is ${payout.amount} ${payout.currency}`,
          };
        }
        return {
          type: "platform_payout",
          payoutId: payout.id,
          outcome: event.type === "payout.paid" ? "paid" : "failed",
          amountCents: payout.amount,
          occurredAt: new Date(event.created * 1000),
        };
      }

      if (event.type !== "payment_intent.succeeded") {
        return { type: "ignored", reason: `unhandled event ${event.type}` };
      }

      const read = readTopUp(event.data.object);
      return "reason" in read
        ? { type: "ignored", reason: read.reason }
        : { type: "top_up_succeeded", ...read };
    },

    async platformBalanceCents() {
      const balance = await stripe.balance.retrieve();
      const usd = (amounts: { amount: number; currency: string }[]) =>
        amounts
          .filter((a) => a.currency === "usd")
          .reduce((sum, a) => sum + a.amount, 0);
      return usd(balance.available) + usd(balance.pending);
    },

    async platformAvailableBalanceCents() {
      const balance = await stripe.balance.retrieve();
      return balance.available
        .filter((a) => a.currency === "usd")
        .reduce((sum, a) => sum + a.amount, 0);
    },

    async listSucceededTopUps(since) {
      const topUps: TopUpPayment[] = [];
      for await (
        const intent of stripe.paymentIntents.list({
          created: { gte: Math.floor(since.getTime() / 1000) },
          limit: 100,
        })
      ) {
        if (intent.status !== "succeeded") continue;
        const read = readTopUp(intent);
        if (!("reason" in read)) topUps.push(read);
      }
      return topUps.reverse();
    },

    async findTopUpPayment(paymentId) {
      let intent: Stripe.PaymentIntent;
      try {
        intent = await stripe.paymentIntents.retrieve(paymentId);
      } catch (err) {
        if (err instanceof Stripe.errors.StripeInvalidRequestError) return null;
        throw err;
      }
      if (intent.status !== "succeeded") return null;
      const read = readTopUp(intent);
      return "reason" in read ? null : read;
    },

    async createCustomer({ ownerId, ownerName }) {
      const customer = await stripe.customers.create(
        { name: ownerName, metadata: { owner_id: ownerId } },
        // Two first top-ups at once make one customer, not two.
        { idempotencyKey: `owner-customer-${ownerId}` },
      );
      return customer.id;
    },

    async listSavedCards(customerId) {
      // Only cards the owner chose to save. Checkout marks those
      // allow_redisplay 'always'; a card used once without saving is not
      // shown again.
      const cards = await stripe.customers.listPaymentMethods(customerId, {
        type: "card",
        allow_redisplay: "always",
        limit: 20,
      });
      return cards.data.flatMap((method): SavedCard[] =>
        method.card
          ? [{
            id: method.id,
            ...cardBrand(method.card.display_brand ?? method.card.brand),
            last4: method.card.last4,
            expMonth: method.card.exp_month,
            expYear: method.card.exp_year,
          }]
          : []
      );
    },

    async removeSavedCard(customerId, cardId) {
      await ownedCard(customerId, cardId);
      await stripe.paymentMethods.detach(cardId);
    },

    async createTopUpCheckout({
      amountCents,
      purpose,
      customerId,
      successUrl,
      cancelUrl,
    }) {
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        allowed_payment_method_types: ["card"],
        line_items: [{
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: amountCents,
            product_data: { name: TOP_UP_PRODUCT_NAME },
          },
        }],
        // The payment, not the session, carries the purpose: both the
        // checkout and the one-click path end in a PaymentIntent, and that is
        // what gets credited.
        payment_intent_data: { metadata: purposeMetadata(purpose) },
        ...(customerId
          ? {
            customer: customerId,
            // The payer ticks a box to save the card. Saved this way, it is
            // offered again in the modal and in later checkouts.
            saved_payment_method_options: { payment_method_save: "enabled" },
          }
          : {}),
        success_url: successUrl,
        cancel_url: cancelUrl,
      });

      if (!session.url) throw new Error("Checkout session has no URL");
      return { url: session.url };
    },

    async chargeSavedCard({
      amountCents,
      purpose,
      customerId,
      cardId,
      idempotencyKey,
    }): Promise<ChargeSavedCardResult> {
      await ownedCard(customerId, cardId);

      let intent: Stripe.PaymentIntent;
      try {
        intent = await stripe.paymentIntents.create(
          {
            amount: amountCents,
            currency: "usd",
            customer: customerId,
            payment_method: cardId,
            allowed_payment_method_types: ["card"],
            confirm: true,
            metadata: purposeMetadata(purpose),
          },
          { idempotencyKey },
        );
      } catch (err) {
        if (err instanceof Stripe.errors.StripeCardError) {
          return {
            status: "declined",
            message: err.message || "Your card was declined.",
          };
        }
        throw err;
      }

      switch (intent.status) {
        case "succeeded":
          return { status: "succeeded", paymentId: intent.id };
        case "processing":
          return { status: "processing", paymentId: intent.id };
        case "requires_action":
          // There is no Stripe.js on the page to run 3D Secure, so the caller
          // sends the payer to Checkout. Cancel this one so an abandoned
          // authentication can never complete it later as a second payment.
          await stripe.paymentIntents.cancel(intent.id);
          return { status: "requires_action" };
        default:
          return {
            status: "declined",
            message: intent.last_payment_error?.message ??
              "The payment did not go through.",
          };
      }
    },

    async createPayoutAccount({ ownerId, ownerName, country, contactEmail }) {
      const account = await stripe.v2.core.accounts.create(
        {
          display_name: ownerName,
          // Required with the recipient configuration.
          contact_email: contactEmail,
          dashboard: "express",
          identity: { country: country.toLowerCase() },
          // Varis pays Stripe's fees and carries negative balances, as a
          // marketplace does. A recipient account never takes payments, so
          // neither should arise in practice.
          defaults: {
            responsibilities: {
              fees_collector: "application",
              losses_collector: "application",
            },
          },
          configuration: {
            recipient: {
              capabilities: {
                stripe_balance: { stripe_transfers: { requested: true } },
              },
            },
          },
          metadata: { owner_id: ownerId },
        },
        // A double click makes one account, not two. The country is in the
        // key because Stripe rejects a reused key with different parameters.
        { idempotencyKey: `owner-payout-account-${ownerId}-${country}` },
      );
      return account.id;
    },

    async createPayoutOnboardingLink({ accountId, refreshUrl, returnUrl }) {
      const link = await stripe.v2.core.accountLinks.create({
        account: accountId,
        use_case: {
          type: "account_onboarding",
          account_onboarding: {
            refresh_url: refreshUrl,
            return_url: returnUrl,
            // Everything Stripe will eventually need, asked once now, so a
            // verified provider isn't stopped later for more.
            collection_options: { fields: "eventually_due" },
          },
        },
      });
      return { url: link.url };
    },

    async createPayoutDashboardLink(accountId) {
      // A v1 endpoint, which takes a v2 account's ID.
      const link = await stripe.accounts.createLoginLink(accountId);
      return { url: link.url };
    },

    async createTransfer({ accountId, amountCents, idempotencyKey, ownerId }) {
      // Stripe forgets an idempotency key after 24 hours, and a rerun after
      // that would create a second transfer. The key doubles as the
      // transfer group, so an earlier transfer is found by looking.
      const earlier = await stripe.transfers.list({
        destination: accountId,
        transfer_group: idempotencyKey,
        limit: 1,
      });
      const found = earlier.data[0];
      if (found) {
        if (found.amount !== amountCents || found.currency !== "usd") {
          throw new Error(
            `${found.id} for ${idempotencyKey} is ${found.amount} ${found.currency}, not ${amountCents} usd`,
          );
        }
        return { status: "transferred", transferId: found.id };
      }

      try {
        const transfer = await stripe.transfers.create(
          {
            amount: amountCents,
            currency: "usd",
            destination: accountId,
            transfer_group: idempotencyKey,
            metadata: { owner_id: ownerId, payout_key: idempotencyKey },
          },
          { idempotencyKey },
        );
        return { status: "transferred", transferId: transfer.id };
      } catch (err) {
        // A request Stripe refused, such as balance_insufficient or an
        // account that can't take transfers: nothing moved. A timeout or a
        // 5xx may have moved money, so it throws and the payout stays held.
        if (err instanceof Stripe.errors.StripeInvalidRequestError) {
          return {
            status: "failed",
            reason: err.code ? `${err.code}: ${err.message}` : err.message,
          };
        }
        throw err;
      }
    },

    async setDailyPayoutSchedule(accountId) {
      // A v1 endpoint, which takes a v2 account's ID; Accounts v2 has no
      // payout settings of its own. Varis carries the losses, so it may
      // choose the interval. delay_days stays at the account's default.
      await stripe.balanceSettings.update(
        { payments: { payouts: { schedule: { interval: "daily" } } } },
        { stripeAccount: accountId },
      );
    },

    async readPayoutAccount(accountId) {
      const account = await stripe.v2.core.accounts.retrieve(accountId, {
        include: ["configuration.recipient", "identity"],
      });
      const country = account.identity?.country;
      return {
        status: payoutAccountStatus(
          account.configuration?.recipient?.capabilities?.stripe_balance
            ?.stripe_transfers,
        ),
        country: country && /^[a-z]{2}$/i.test(country)
          ? country.toUpperCase()
          : null,
      };
    },

    parsePayoutAccountEvent(rawBody, signature): PayoutAccountEvent {
      if (!accountWebhookSecret) {
        throw new Error("STRIPE_ACCOUNT_WEBHOOK_SECRET is not set");
      }

      let notification;
      try {
        notification = stripe.parseEventNotification(
          rawBody,
          signature,
          accountWebhookSecret,
        );
      } catch (err) {
        throw new InvalidWebhookError(
          err instanceof Error ? err.message : "Invalid signature",
        );
      }

      // A provider's bank payout failed: a v1 event in the connected
      // account's context, which names the account.
      if (notification.type === "v1.payout.failed") {
        const accountId = notification.context?.segments
          .findLast((segment) => segment.startsWith("acct_"));
        const payoutId = notification.related_object?.id;
        if (!accountId || !payoutId) {
          return {
            type: "ignored",
            reason: "v1.payout.failed names no connected account",
          };
        }
        return {
          type: "provider_payout_failed",
          eventId: notification.id,
          accountId,
          payoutId,
        };
      }

      // v2.core.account.updated and v2.core.account[...].*, but not
      // v2.core.account_link.* or v2.core.account_person.*.
      if (!/^v2\.core\.account[.[]/.test(notification.type)) {
        return {
          type: "ignored",
          reason: `unhandled event ${notification.type}`,
        };
      }
      const related = "related_object" in notification
        ? notification.related_object
        : null;
      const accountId = related && "id" in related ? related.id : null;
      if (typeof accountId !== "string" || !accountId.startsWith("acct_")) {
        return {
          type: "ignored",
          reason: `${notification.type} names no account`,
        };
      }
      return { type: "payout_account_changed", accountId };
    },
  };
}

type TransfersCapability = {
  status: "active" | "pending" | "rejected" | "restricted" | "unsupported";
  status_details: Array<{
    resolution: "contact_stripe" | "no_resolution" | "provide_info";
  }>;
};

/**
 * The transfers capability, in payouts_status terms. Restricted is kept for
 * what the provider can't fix by finishing onboarding: Stripe asks for more
 * information on every new account, and that is pending, not restricted.
 */
export function payoutAccountStatus(
  transfers: TransfersCapability | undefined,
): PayoutAccountStatus {
  switch (transfers?.status) {
    case "active":
      return "verified";
    case "rejected":
    case "unsupported":
      return "restricted";
    case "restricted":
      return transfers.status_details.some((detail) =>
          detail.resolution !== "provide_info"
        )
        ? "restricted"
        : "pending";
    default:
      return "pending";
  }
}

let adapter: PaymentAdapter | null = null;

/** The app's payment adapter, built on first use. */
export function paymentAdapter(): PaymentAdapter {
  if (!adapter) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
    adapter = createStripePaymentAdapter(new Stripe(key));
  }
  return adapter;
}

/**
 * A PaymentIntent as a top-up, or why it isn't one. The webhook and the
 * reconciliation job both read payments through here, so they can never
 * disagree about what a payment was for.
 */
function readTopUp(
  intent: Stripe.PaymentIntent,
): TopUpPayment | { reason: string } {
  const ownerId = intent.metadata?.owner_id;
  const credits = intent.metadata?.credits;

  // A payment Varis did not create, such as one from `stripe trigger`.
  if (!ownerId || !credits) return { reason: `${intent.id} is not a top-up` };
  if (intent.currency !== "usd") {
    return { reason: `${intent.id} is in ${intent.currency}, not usd` };
  }
  if (!/^[1-9][0-9]*$/.test(credits)) {
    return { reason: `${intent.id} has malformed credits metadata` };
  }
  return {
    paymentId: intent.id,
    ownerId,
    credits: Number(credits),
    amountReceivedCents: intent.amount_received,
  };
}

/**
 * Metadata values are strings in Stripe. Numbers go in as integers written
 * out in full, so the webhook reads back exactly what was sent.
 */
function purposeMetadata(purpose: TopUpPurpose): Record<string, string> {
  return {
    owner_id: purpose.ownerId,
    credits: String(purpose.credits),
    ...(purpose.userId ? { user_id: purpose.userId } : {}),
  };
}

/** Stripe's brand strings, both display_brand and the older brand field. */
const BRANDS: Record<string, { brand: CardBrand; brandName: string }> = {
  visa: { brand: "visa", brandName: "Visa" },
  mastercard: { brand: "mastercard", brandName: "Mastercard" },
  american_express: { brand: "amex", brandName: "Amex" },
  amex: { brand: "amex", brandName: "Amex" },
  discover: { brand: "discover", brandName: "Discover" },
  diners_club: { brand: "diners", brandName: "Diners Club" },
  diners: { brand: "diners", brandName: "Diners Club" },
  jcb: { brand: "jcb", brandName: "JCB" },
  union_pay: { brand: "unionpay", brandName: "UnionPay" },
  unionpay: { brand: "unionpay", brandName: "UnionPay" },
  cartes_bancaires: {
    brand: "cartes_bancaires",
    brandName: "Cartes Bancaires",
  },
  eftpos_australia: { brand: "eftpos", brandName: "eftpos" },
  interac: { brand: "interac", brandName: "Interac" },
};

function cardBrand(
  stripeBrand: string,
): { brand: CardBrand; brandName: string } {
  return BRANDS[stripeBrand] ?? { brand: "unknown", brandName: "Card" };
}
