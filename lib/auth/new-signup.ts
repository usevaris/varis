import "server-only";
import type { User } from "@supabase/supabase-js";
import { addSignupContact } from "@/lib/email/resend";
import { adminClient } from "@/lib/supabase/admin";

// Adds a new user to Resend once they can sign in.
//
// handle_new_user creates the owner inside Supabase Auth's insert, where no
// TypeScript runs. So this runs at the first server hop after it: the GitHub
// callback, and a server action the email-code step calls once verifyOtp
// succeeds. Both also run for returning users, hence the age check.

/** How recent a sign-up or confirmation must be to count as new. */
export const NEW_SIGNUP_WINDOW_MS = 10 * 60 * 1000;

/**
 * True for an account created or email-confirmed in the last ten minutes. The
 * confirmation time catches an email sign-up that verifies its code later,
 * from sign-in. A returning user inside the window is sent again, which
 * addSignupContact treats as a duplicate.
 */
export function isNewSignup(user: User, now: number = Date.now()): boolean {
  return [user.created_at, user.email_confirmed_at].some(
    (at) => at != null && now - Date.parse(at) < NEW_SIGNUP_WINDOW_MS,
  );
}

/**
 * Adds the user to Resend's sign-up segment if they just signed up. Names come
 * from public.users, as handle_new_user stored them. Never throws.
 */
export async function addNewSignupToResend(user: User): Promise<void> {
  if (!user.email || !isNewSignup(user)) return;

  // Unread names only cost the contact its names, never the contact itself.
  const { data } = await adminClient()
    .from("users")
    .select("first_name, last_name")
    .eq("id", user.id)
    .maybeSingle();

  await addSignupContact({
    userId: user.id,
    email: user.email,
    firstName: data?.first_name,
    lastName: data?.last_name,
  });
}
