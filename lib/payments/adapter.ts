// The payment processor, as the rest of Varis sees it.
//
// Nothing outside lib/payments imports a processor's SDK or types. Everything
// here is in Varis terms: whole US cents, owners, saved cards. stripe.ts is
// the one implementation; another processor would be another file behind
// this same interface.
//
// The adapter knows nothing about the database. Which customer belongs to
// which owner is decided in top-up.ts, which calls this with IDs it trusts.

/** A reusable card on an owner's customer, safe to show in the browser. */
export type SavedCard = {
  id: string;
  /**
   * Which network, as a stable key: the dashboard draws
   * public/card-brands/<brand>.svg for it.
   */
  brand: CardBrand;
  /** Display name, for example "Visa" or "Mastercard". */
  brandName: string;
  last4: string;
  expMonth: number;
  expYear: number;
};

export type CardBrand =
  | "visa"
  | "mastercard"
  | "amex"
  | "discover"
  | "diners"
  | "jcb"
  | "unionpay"
  | "cartes_bancaires"
  | "eftpos"
  | "interac"
  | "unknown";

/**
 * What every top-up payment carries, so crediting never depends on who
 * started it. M2's webhook reads it back from the payment.
 */
export type TopUpPurpose = {
  ownerId: string;
  /** Credits to add, already converted from cents with lib/money.ts. */
  credits: number;
  /** The member who paid from the dashboard. Absent on the public fund page. */
  userId?: string;
};

export type ChargeSavedCardResult =
  | { status: "succeeded"; paymentId: string }
  /** Accepted; the processor finishes it shortly. Credit arrives by webhook. */
  | { status: "processing"; paymentId: string }
  /** The bank wants the cardholder to authenticate. Nothing was charged. */
  | { status: "requires_action" }
  /** Declined. The message is the processor's, written for the cardholder. */
  | { status: "declined"; message: string };

/** A succeeded payment that Varis created as a top-up. */
export type TopUpPayment = {
  /** The processor's payment ID: credit_topup's external reference. */
  paymentId: string;
  ownerId: string;
  /** The credits the payment was created for, from its metadata. */
  credits: number;
  /** What actually arrived, in US cents. */
  amountReceivedCents: number;
};

/**
 * A processor event, as Varis cares about it. Everything else the processor
 * sends arrives as "ignored", with a reason for the log.
 */
export type PaymentEvent =
  | ({ type: "top_up_succeeded" } & TopUpPayment)
  | {
    /** A payout from the platform's balance to its own bank account. */
    type: "platform_payout";
    payoutId: string;
    /** Paid, or returned by the bank after being paid. */
    outcome: "paid" | "failed";
    amountCents: number;
    /** When the processor says it happened. */
    occurredAt: Date;
  }
  | {
    /**
     * A transfer to a provider was reversed, in part or in full, by someone
     * at Varis in the processor's dashboard. Varis never reverses one in
     * code yet, so this needs a human to record it in the ledger.
     */
    type: "provider_transfer_reversed";
    eventId: string;
    transferId: string;
    accountId: string;
    amountCents: number;
    amountReversedCents: number;
  }
  | { type: "ignored"; reason: string };

/**
 * Where a provider's payout account stands. Varis stores this as
 * payouts_status; not_started is the absence of an account, so the
 * processor never reports it.
 */
export type PayoutAccountStatus = "pending" | "verified" | "restricted";

/**
 * A change to a provider's payout account, as Varis cares about it. The
 * processor sends only a notice that something changed; the status is read
 * fresh from the processor, so events arriving out of order can't leave a
 * stale one.
 */
export type PayoutAccountEvent =
  | { type: "payout_account_changed"; accountId: string }
  | {
    /**
     * A payout from a provider's account to their bank failed. The money
     * went back to their Stripe balance, not to Varis, so the ledger is
     * unchanged: the transfer still happened. Stripe disables that bank
     * account and retries once the provider fixes it.
     */
    type: "provider_payout_failed";
    eventId: string;
    accountId: string;
    payoutId: string;
  }
  | { type: "ignored"; reason: string };

/**
 * The outcome of a transfer to a provider's payout account. Anything the
 * adapter can't call one or the other, such as a timeout, throws instead:
 * the payout stays held and the next run retries it with the same key.
 */
export type TransferResult =
  | { status: "transferred"; transferId: string }
  /** The processor refused it, so nothing moved. Its message, for the log. */
  | { status: "failed"; reason: string };

export interface PaymentAdapter {
  /**
   * Everything in the platform's own account, available and pending, in US
   * cents. Includes money that belongs to customers and providers;
   * platform_position subtracts that.
   */
  platformBalanceCents(): Promise<number>;

  /**
   * What the platform can transfer right now, in US cents: the available
   * balance only. Pending funds can't fund a transfer.
   */
  platformAvailableBalanceCents(): Promise<number>;

  /** Every succeeded top-up created at or after `since`, oldest first. */
  listSucceededTopUps(since: Date): Promise<TopUpPayment[]>;

  /**
   * One payment by ID, if it is a succeeded top-up. Null when it doesn't
   * exist, hasn't succeeded, or isn't a top-up.
   */
  findTopUpPayment(paymentId: string): Promise<TopUpPayment | null>;

  /**
   * Verifies a webhook request's signature and reads its event. Throws
   * InvalidWebhookError when the signature does not check out.
   */
  parseWebhookEvent(rawBody: string, signature: string): PaymentEvent;

  /**
   * Creates the processor customer for an owner. Repeating it for the same
   * owner within a day returns the same customer.
   */
  createCustomer(args: { ownerId: string; ownerName: string }): Promise<string>;

  /** Cards the owner chose to save, newest first. */
  listSavedCards(customerId: string): Promise<SavedCard[]>;

  /**
   * Removes a saved card. Throws CardNotFoundError when the card does not
   * belong to this customer.
   */
  removeSavedCard(customerId: string, cardId: string): Promise<void>;

  /**
   * A hosted checkout page for one top-up. With a customer, the payer may
   * save the card to it; without one, nothing is saved anywhere.
   */
  createTopUpCheckout(args: {
    amountCents: number;
    purpose: TopUpPurpose;
    customerId: string | null;
    successUrl: string;
    cancelUrl: string;
  }): Promise<{ url: string }>;

  /**
   * Charges a saved card while the owner is present. Throws
   * CardNotFoundError when the card does not belong to this customer.
   *
   * The idempotency key makes a double click one charge.
   */
  chargeSavedCard(args: {
    amountCents: number;
    purpose: TopUpPurpose;
    customerId: string;
    cardId: string;
    idempotencyKey: string;
  }): Promise<ChargeSavedCardResult>;

  /**
   * Creates the account a provider's earnings are paid into, in a country
   * from payout-countries.ts. Repeating it for the same owner within a day
   * returns the same account.
   */
  createPayoutAccount(args: {
    ownerId: string;
    ownerName: string;
    /** ISO 3166-1 alpha-2, uppercase. */
    country: string;
    /** Where the processor reaches the provider. Required for payouts. */
    contactEmail: string;
  }): Promise<string>;

  /**
   * A single-use link into the processor's hosted onboarding for this
   * account. It expires within minutes, so create it only to redirect.
   */
  createPayoutOnboardingLink(args: {
    accountId: string;
    /** Where an expired or reused link sends the provider, to get a new one. */
    refreshUrl: string;
    /** Where the provider lands after leaving onboarding, finished or not. */
    returnUrl: string;
  }): Promise<{ url: string }>;

  /** A single-use sign-in to the provider's own payouts dashboard. */
  createPayoutDashboardLink(accountId: string): Promise<{ url: string }>;

  /**
   * Moves a provider's earnings from the platform's available balance to
   * their payout account, in US cents.
   *
   * The idempotency key is the payout's, payout:<owner_id>:<YYYY-MM>. The
   * same key again returns the first transfer, even after the processor has
   * forgotten the key, so a rerun never pays twice.
   */
  createTransfer(args: {
    accountId: string;
    amountCents: number;
    idempotencyKey: string;
    ownerId: string;
  }): Promise<TransferResult>;

  /**
   * Pays the account's balance out to its bank every day, as soon as funds
   * are available, so a monthly transfer reaches the bank within days.
   */
  setDailyPayoutSchedule(accountId: string): Promise<void>;

  /**
   * The account's status and country, read from the processor now. The
   * country is ISO 3166-1 alpha-2, uppercase, or null if not reported.
   */
  readPayoutAccount(
    accountId: string,
  ): Promise<{ status: PayoutAccountStatus; country: string | null }>;

  /**
   * Verifies a payout account notification's signature and reads it. Throws
   * InvalidWebhookError when the signature does not check out.
   */
  parsePayoutAccountEvent(
    rawBody: string,
    signature: string,
  ): PayoutAccountEvent;
}

/** The card is unknown, or saved on a different customer. */
export class CardNotFoundError extends Error {
  constructor() {
    super("card_not_found");
    this.name = "CardNotFoundError";
  }
}

/** A webhook request that is not provably from the processor. */
export class InvalidWebhookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidWebhookError";
  }
}
