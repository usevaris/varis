import "server-only";
import { Resend } from "resend";
import { reportError } from "@/lib/error-reporting";

// Resend, through the resend package: sending email, and adding new users as
// contacts. The SDK returns API errors as { error } rather than throwing; it
// throws only on an aborted request, so each call still sits in a try.
//
// https://resend.com/docs/api-reference/emails/send-email
// https://resend.com/docs/api-reference/contacts/create-contact

/** How long a Resend call may take before it's abandoned. */
const RESEND_TIMEOUT_MS = 10_000;

export type Email = {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  /**
   * Resend drops a second send with the same key within 24 hours, so a
   * retried request can't mail someone twice. At most 256 characters.
   */
  idempotencyKey?: string;
};

export type SendResult = { ok: true; id: string } | {
  ok: false;
  error: string;
};

/**
 * Sends one email. Never throws: a failed send is returned, for the caller to
 * log, because an email is almost never worth failing the request that
 * triggered it.
 */
export async function sendEmail(email: Email): Promise<SendResult> {
  const resend = resendClient();
  if (!resend) return { ok: false, error: "RESEND_API_KEY is not set" };

  try {
    const { data, error } = await resend.emails.send(
      {
        from: email.from,
        to: [email.to],
        subject: email.subject,
        html: email.html,
        text: email.text,
        ...(email.replyTo && { replyTo: email.replyTo }),
      },
      {
        ...(email.idempotencyKey && { idempotencyKey: email.idempotencyKey }),
        signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
      },
    );

    if (error) {
      return {
        ok: false,
        error: `Resend answered ${error.statusCode}: ${error.name}: ${error.message}`,
      };
    }
    return { ok: true, id: data.id };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

/** The Resend segment every new Varis user joins. */
export const SIGNUP_SEGMENT_ID = "71bc0ddd-f92d-4b78-9aaf-8f33b2f51c5f";

export type SignupContact = {
  /** Supabase user ID. The only identifier sent to Sentry. */
  userId: string;
  email: string;
  firstName?: string | null;
  lastName?: string | null;
};

/**
 * Adds a new user to Resend's contacts, in the sign-up segment. Never throws,
 * and reports a failure to Sentry with the user ID only: a missed contact is
 * never worth failing a sign-up.
 *
 * - A missing or blank name is left out, not sent as an empty string.
 * - unsubscribed is never sent, so this can't resubscribe someone who opted
 *   out.
 * - Resend documents no duplicate-email behaviour, and the SDK has no error
 *   code for it. A 409, or an error whose message says the contact already
 *   exists, counts as already added and isn't reported.
 */
export async function addSignupContact(contact: SignupContact): Promise<void> {
  const resend = resendClient();
  if (!resend) return;

  const firstName = contact.firstName?.trim();
  const lastName = contact.lastName?.trim();

  try {
    const { error } = await resend.contacts.create(
      {
        email: contact.email,
        ...(firstName && { firstName }),
        ...(lastName && { lastName }),
        segments: [{ id: SIGNUP_SEGMENT_ID }],
      },
      { signal: AbortSignal.timeout(RESEND_TIMEOUT_MS) },
    );
    if (!error || isDuplicateContact(error)) return;

    // The message can echo the address back, so only the code and status
    // leave this function.
    console.error("[resend] contact not added", {
      name: error.name,
      statusCode: error.statusCode,
    });
    reportError(
      new Error(
        `Resend contacts.create failed: ${error.name} ${error.statusCode}`,
      ),
      { where: "email.add_signup_contact", userId: contact.userId },
    );
  } catch (error) {
    console.error("[resend] contact not added", { error: String(error) });
    reportError(
      new Error(`Resend contacts.create threw: ${errorName(error)}`),
      { where: "email.add_signup_contact", userId: contact.userId },
    );
  }
}

function isDuplicateContact(error: {
  message: string;
  statusCode: number | null;
}): boolean {
  return error.statusCode === 409 || /already exists/i.test(error.message);
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

/** A client, or null when the API key is unset or a placeholder, as in tests. */
function resendClient(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  return apiKey && !apiKey.startsWith("re_stub") ? new Resend(apiKey) : null;
}
