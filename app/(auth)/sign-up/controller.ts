import { browserClient } from "@/lib/supabase/client";
import { Validator } from "@/app/_shared/components/inputs";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DEFAULT_SIGNED_IN_PATH, safeNextPath } from "@/lib/auth/next-path";
import { utmCookieValue, utmFromCookie } from "@/lib/attribution";

export default function SignUpController() {
  const router = useRouter();
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [fn, setFn] = useState<string>("");
  const [ln, setLn] = useState<string>("");
  const [error, setError] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  // True once Supabase has emailed the confirmation code: the page then
  // shows the code step in place of this form.
  const [awaitingCode, setAwaitingCode] = useState(false);

  function validate() {
    const emailError = new Validator().required().email().validate(email) ??
      undefined;
    const fnError = new Validator().required().validate(fn) ?? undefined;
    const lnError = new Validator().required().validate(ln) ?? undefined;
    const pwError = new Validator().required()
      .minLength(8, "Password must be 8 chars or more")
      .validate(password) ?? undefined;
    const hasError = emailError || fnError || lnError || pwError;

    return hasError
      ? { email: emailError, fn: fnError, ln: lnError, password: pwError }
      : null;
  }

  const clearError = () => setError({});

  async function submit() {
    const errors = validate();
    if (!!errors) {
      setError(errors as Record<string, string>);
      return;
    }

    clearError();
    setLoading(true);

    // The first marketing touch, which handle_new_user stores once.
    const utm = utmFromCookie(utmCookieValue(document.cookie));

    const supabase = browserClient();
    const { data, error: authError } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { first_name: fn, last_name: ln, ...utm } },
    });

    setLoading(false);

    if (authError) {
      setError({ form: authError.message });
      return;
    }

    // No session means the address must be confirmed first, with the code
    // Supabase just emailed. The code step finishes signing in.
    if (!data.session) {
      setAwaitingCode(true);
      return;
    }

    // Read at submit rather than with useSearchParams, which would need a
    // Suspense boundary around the whole form.
    const next = safeNextPath(
      new URLSearchParams(window.location.search).get("next"),
    );
    router.push(next ?? DEFAULT_SIGNED_IN_PATH);
  }

  return {
    email,
    setEmail,
    password,
    setPassword,
    fn,
    setFn,
    ln,
    setLn,
    submit,
    error,
    loading,
    awaitingCode,
    changeEmail: () => setAwaitingCode(false),
  };
}
