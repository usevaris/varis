import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email/resend";
import {
  WAITLIST_FROM,
  waitlistAcknowledgement,
} from "@/lib/email/waitlist-acknowledgement";

export type JoinResult = { ok: true } | { ok: false; error: string };

/** Mirrors the loose format check in public.join_waitlist. */
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Adds an email to the waitlist and, if it is new, sends the acknowledgement.
 *
 * A repeat sign-up succeeds quietly and sends nothing, so the form can't be
 * used to mail an address more than once. A failed send is logged and never
 * fails the sign-up: the email is on the list either way, and that is what
 * the person asked for.
 */
export async function joinWaitlist(input: string): Promise<JoinResult> {
  const email = input.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return { ok: false, error: "Enter a valid email address." };
  }

  const { data: isNew, error } = await adminClient().rpc("join_waitlist", {
    arg_email: email,
  });

  if (error) {
    if (error.code === "22023") {
      return { ok: false, error: "Enter a valid email address." };
    }
    console.error("[waitlist] join failed", { error });
    return { ok: false, error: "Couldn't add you to the list. Try again." };
  }

  if (isNew === true) {
    const message = waitlistAcknowledgement(email);
    const sent = await sendEmail({
      from: WAITLIST_FROM,
      to: email,
      subject: message.subject,
      html: message.html,
      text: message.text,
      // One acknowledgement per address, even if this request is retried.
      idempotencyKey: `waitlist-ack:${email}`,
    });
    if (!sent.ok) {
      console.error("[waitlist] acknowledgement not sent", {
        error: sent.error,
      });
    }
  }

  return { ok: true };
}
