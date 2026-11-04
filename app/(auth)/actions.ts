"use server";

import { addNewSignupToResend } from "@/lib/auth/new-signup";
import { serverClient } from "@/lib/supabase/server";

/**
 * Called by the email-code step once verifyOtp succeeds. Reads the user from
 * the session the verification just set, never from the browser. Never
 * throws.
 */
export async function addNewSignupToResendAction(): Promise<void> {
  const supabase = await serverClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) await addNewSignupToResend(user);
}
