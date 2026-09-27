import "server-only";
import { createHmac } from "node:crypto";
import { adminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email/resend";
import {
  WAITLIST_FROM,
  waitlistAcknowledgement,
} from "@/lib/email/waitlist-acknowledgement";

export type JoinResult = { ok: true } | { ok: false; error: string };

type Outcome = "rate_limited" | "already_listed" | "joined" | "joined_quiet";

/** Mirrors the loose format check in public.join_waitlist. */
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const INVALID_EMAIL = "Enter a valid email address.";

/** Where a sign-up came from, from Vercel's geolocation headers. */
export type SignUpLocation = {
  countryCode?: string | null;
  region?: string | null;
  /** Vercel percent-encodes non-ASCII characters (RFC 3986). */
  city?: string | null;
};

/**
 * The visitor's IP as the database stores it: an HMAC keyed with a server
 * secret, so private.waitlist never holds an address, and a leaked row can't
 * be reversed by hashing all four billion IPv4 addresses.
 *
 * Keyed with SUPABASE_SECRET_KEY, which every server environment already
 * has. Rotating that key only resets the rate-limit counts.
 */
export function hashIp(ip: string): string {
  const key = process.env.SUPABASE_SECRET_KEY ?? "";
  return createHmac("sha256", key).update(ip).digest("hex");
}

/**
 * Adds an email to the waitlist, within rate limits, and acknowledges it once.
 *
 * - `honeypot` is the hidden field people never fill in. When a bot fills it,
 *   this pretends to succeed and does nothing, so the bot learns nothing.
 * - `location` is stored with the email, so the list shows where sign-ups
 *   come from without keeping an IP address.
 * - public.join_waitlist refuses more than 5 sign-ups per IP per 10 minutes,
 *   and stops acknowledgements past 100 an hour across everyone, while still
 *   listing the email.
 * - A repeat sign-up succeeds quietly and sends nothing, so the form can't be
 *   used to mail an address more than once.
 * - A failed send is logged and never fails the sign-up: the email is on the
 *   list either way, and that is what the person asked for.
 */
export async function joinWaitlist(
  input: string,
  context: { ip: string; honeypot?: string; location?: SignUpLocation },
): Promise<JoinResult> {
  if (context.honeypot) return { ok: true };

  const email = input.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return { ok: false, error: INVALID_EMAIL };
  }

  const location = context.location ?? {};
  const { data: outcome, error } = await adminClient().rpc("join_waitlist", {
    arg_email: email,
    arg_ip_hash: hashIp(context.ip),
    arg_country_code: location.countryCode ?? null,
    arg_region: location.region ?? null,
    arg_city: decodeCity(location.city),
  });

  if (error) {
    if (error.code === "22023") return { ok: false, error: INVALID_EMAIL };
    console.error("[waitlist] join failed", { error });
    return { ok: false, error: "Couldn't add you to the list. Try again." };
  }

  switch (outcome as Outcome) {
    case "rate_limited":
      return {
        ok: false,
        error: "Too many sign-ups from here. Wait a few minutes and try again.",
      };

    case "joined_quiet":
      console.warn("[waitlist] hourly acknowledgement cap reached", { email });
      return { ok: true };

    case "joined": {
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
      return { ok: true };
    }

    default:
      return { ok: true };
  }
}

/** Vercel percent-encodes a city's non-ASCII characters; store it readable. */
function decodeCity(city: string | null | undefined): string | null {
  if (!city) return null;
  try {
    return decodeURIComponent(city);
  } catch {
    return city;
  }
}
