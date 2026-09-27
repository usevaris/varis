import { browserClient } from "@/lib/supabase/client";
import { Validator } from "@/app/_shared/components/inputs";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DEFAULT_SIGNED_IN_PATH, safeNextPath } from "@/lib/auth/next-path";

export default function SignInController() {
  const router = useRouter();
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [error, setError] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  function validate() {
    const emailError = new Validator().required().email().validate(email) ??
      undefined;
    const pwError = new Validator().required().validate(password) ??
      undefined;
    const hasError = emailError || pwError;

    return hasError ? { email: emailError, password: pwError } : null;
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

    const supabase = browserClient();
    const { error: authError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    setLoading(false);

    if (authError) {
      setError({ form: authError.message });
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
    submit,
    error,
    loading,
  };
}
