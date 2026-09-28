"use client";

import type { SubmitEvent } from "react";
import { Button } from "@/app/_shared/components/button";
import { EMAIL_CODE_LENGTH, isCompleteCode } from "@/lib/auth/email-code";
import { CodeField } from "./code-field";
import VerifyEmailController from "./verify-email-controller";

/**
 * Asks for the code emailed to `email`, in place of the sign-up or sign-in
 * form rather than on a page of its own. Submits itself once the last digit
 * is in; the button is there for anyone whose code didn't auto-submit.
 */
export function VerifyEmailStep(
  { email, onBack }: { email: string; onBack: () => void },
) {
  const { code, changeCode, verify, resend, cooldown, error, notice, verifying } =
    VerifyEmailController(email);

  function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    verify();
  }

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-2xl font-semibold text-center text-fg">
        Check your email
      </h1>
      <p className="mt-3 text-sm text-center text-fg/60">
        Enter the {EMAIL_CODE_LENGTH}-digit code we sent to{" "}
        <span className="font-medium text-fg">{email}</span>.
      </p>
      <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-4">
        <CodeField
          label="Verification code"
          value={code}
          onChange={changeCode}
          onComplete={(complete) => verify(complete)}
          disabled={verifying}
          invalid={error !== null}
        />
        {error && <p className="text-xs text-red-500 text-center">{error}</p>}
        {notice && <p className="text-xs text-fg/60 text-center">{notice}</p>}
        <Button
          className="mt-4"
          type="submit"
          disabled={verifying || !isCompleteCode(code)}
        >
          {verifying ? "Verifying…" : "Verify email"}
        </Button>
      </form>
      <p className="mt-12 text-sm text-center text-fg/60">
        Didn&apos;t get it?{" "}
        <button
          type="button"
          onClick={resend}
          disabled={cooldown > 0}
          className="font-medium text-fg cursor-pointer disabled:cursor-default disabled:text-fg/40"
        >
          {cooldown > 0 ? `Send a new code in ${cooldown}s` : "Send a new code"}
        </button>
      </p>
      <p className="mt-2 text-sm text-center">
        <button
          type="button"
          onClick={onBack}
          className="text-fg/60 hover:text-fg cursor-pointer"
        >
          Use a different email
        </button>
      </p>
    </div>
  );
}
