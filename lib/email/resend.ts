import "server-only";

// Sends email through Resend's HTTP API. fetch rather than the resend
// package: one endpoint, and one dependency fewer.
//
// https://resend.com/docs/api-reference/emails/send-email

const RESEND_API_URL = "https://api.resend.com/emails";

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

export type SendResult = { ok: true; id: string } | { ok: false; error: string };

/**
 * Sends one email. Never throws: a failed send is returned, for the caller to
 * log, because an email is almost never worth failing the request that
 * triggered it.
 */
export async function sendEmail(email: Email): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.startsWith("re_stub")) {
    return { ok: false, error: "RESEND_API_KEY is not set" };
  }

  try {
    const response = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(email.idempotencyKey && { "Idempotency-Key": email.idempotencyKey }),
      },
      body: JSON.stringify({
        from: email.from,
        to: [email.to],
        subject: email.subject,
        html: email.html,
        text: email.text,
        ...(email.replyTo && { reply_to: email.replyTo }),
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      return {
        ok: false,
        error: `Resend answered ${response.status}: ${await response.text()}`,
      };
    }

    const { id } = (await response.json()) as { id: string };
    return { ok: true, id };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}
