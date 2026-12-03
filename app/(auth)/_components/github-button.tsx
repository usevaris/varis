"use client";

import { Button } from "@/app/_shared/components/button";
import { githubCallbackUrl } from "@/lib/auth/github";
import { browserClient } from "@/lib/supabase/client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

/**
 * Continue with GitHub, on sign-in and sign-up alike. Shows the error when
 * /sign-in/callback sent the visitor back with ?error=github.
 */
export function GitHubButton() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signInWithGitHub() {
    setError(null);
    setLoading(true);

    const params = new URLSearchParams(window.location.search);
    const { error: authError } = await browserClient().auth.signInWithOAuth({
      provider: "github",
      options: {
        redirectTo: githubCallbackUrl(
          window.location.origin,
          params.get("next"),
        ),
      },
    });

    // On success the browser is already leaving for GitHub.
    if (authError) {
      setLoading(false);
      setError(authError.message);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="secondary"
        onClick={signInWithGitHub}
        disabled={loading}
      >
        <GitHubMark />
        {loading ? "Opening GitHub…" : "Continue with GitHub"}
      </Button>
      {error
        ? <p className="text-xs text-danger text-center">{error}</p>
        : (
          <Suspense fallback={null}>
            <CallbackError />
          </Suspense>
        )}
    </div>
  );
}

/** The error /sign-in/callback reports by sending the visitor back with ?error=github. */
function CallbackError() {
  if (useSearchParams().get("error") !== "github") return null;
  return (
    <p className="text-xs text-danger text-center">
      GitHub sign-in didn&apos;t finish. Try again.
    </p>
  );
}

/** "or", between the GitHub button and the email form. */
export function AuthDivider() {
  return (
    <div className="my-6 flex items-center gap-3 text-xs text-fg/50">
      <span className="h-px flex-1 bg-fg/8" />
      or
      <span className="h-px flex-1 bg-fg/8" />
    </div>
  );
}

/** GitHub's mark. lucide-react dropped brand icons. */
function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 fill-current">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}
