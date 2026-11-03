import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  describeCodeError,
  isCompleteCode,
  RESEND_COOLDOWN_SECONDS,
} from "@/lib/auth/email-code";
import { DEFAULT_SIGNED_IN_PATH, safeNextPath } from "@/lib/auth/next-path";
import { browserClient } from "@/lib/supabase/client";
import { addNewSignupToResendAction } from "../actions";

/**
 * The email-code step shown after sign-up, and at sign-in for an account
 * that never confirmed its address. Verifying the code confirms the address
 * and signs the user in, so a correct code goes straight on to where they
 * were headed.
 */
export default function VerifyEmailController(email: string) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  // A code was sent just before this step opened, so resending waits too.
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS);
  // Auto-submit and the button can both fire for the same code; only the
  // first may reach Supabase.
  const inFlight = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  function changeCode(next: string) {
    setCode(next);
    setError(null);
  }

  async function verify(candidate: string = code) {
    if (inFlight.current || !isCompleteCode(candidate)) return;
    inFlight.current = true;
    setVerifying(true);
    setError(null);
    setNotice(null);

    const { error: authError } = await browserClient().auth.verifyOtp({
      email,
      token: candidate,
      type: "email",
    });

    if (authError) {
      inFlight.current = false;
      setVerifying(false);
      setError(describeCodeError(authError));
      // Cleared, so the next attempt starts from the first box.
      setCode("");
      return;
    }

    // A failed call costs a Resend contact, never the sign-in.
    await addNewSignupToResendAction().catch(() => {});

    // Read at submit rather than with useSearchParams, which would need a
    // Suspense boundary around the whole form.
    const next = safeNextPath(
      new URLSearchParams(window.location.search).get("next"),
    );
    router.push(next ?? DEFAULT_SIGNED_IN_PATH);
  }

  async function resend() {
    if (cooldown > 0) return;
    setError(null);
    setNotice(null);

    const { error: authError } = await browserClient().auth.resend({
      type: "signup",
      email,
    });

    if (authError) {
      setError(describeCodeError(authError));
      return;
    }
    setCode("");
    setNotice("We sent a new code.");
    setCooldown(RESEND_COOLDOWN_SECONDS);
  }

  return { code, changeCode, verify, resend, cooldown, error, notice, verifying };
}
