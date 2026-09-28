// The 6-digit code Supabase emails to confirm a new account's address.
//
// Sign-up sends it; the sign-up page then asks for it in place, without a
// page of its own. Sign-in asks for it too when an account never finished
// confirming. Sign-in never asks for it otherwise: that would be two-factor
// authentication, which comes after the MVP.
//
// The Supabase project sends the code instead of a link: its "Confirm
// signup" email template shows {{ .Token }}. The code is verified with
// verifyOtp({ email, token, type: "email" }); Supabase deprecates the older
// "signup" type there. A new one is sent with resend({ type: "signup" }),
// at most once every 60 seconds.

/** Digits in the code. Must match the Supabase project's email OTP length. */
export const EMAIL_CODE_LENGTH = 6;

/** Supabase lets an address request a new code once per this many seconds. */
export const RESEND_COOLDOWN_SECONDS = 60;

/**
 * Keeps only digits, and no more than a code holds. Pasting "123 456", or a
 * code copied with the email's surrounding text, still yields "123456".
 */
export function codeDigits(value: string): string {
  return value.replace(/\D/g, "").slice(0, EMAIL_CODE_LENGTH);
}

/** True once every digit is in, which is when the form submits itself. */
export function isCompleteCode(code: string): boolean {
  return code.length === EMAIL_CODE_LENGTH && /^\d+$/.test(code);
}

/**
 * A plain sentence for a failed verify or resend, from Supabase's error
 * code rather than its message text, which can change.
 */
export function describeCodeError(
  error: { code?: string; message: string },
): string {
  switch (error.code) {
    // Supabase reports a wrong code and an expired one the same way.
    case "otp_expired":
      return "That code is wrong or has expired. Check it, or send a new one.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Too many attempts. Wait a minute, then try again.";
    default:
      return error.message;
  }
}
