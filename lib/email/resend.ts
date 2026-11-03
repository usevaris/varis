import "server-only";
import { Resend } from "resend";

// Sends email through the resend package. The SDK returns API errors as
// { error } rather than throwing; it throws only on an aborted request, so
// each call still sits in a try.
//
// https://resend.com/docs/api-reference/emails/send-email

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

/** A client, or null when the API key is unset or a placeholder, as in tests. */
function resendClient(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  return apiKey && !apiKey.startsWith("re_stub") ? new Resend(apiKey) : null;
}
