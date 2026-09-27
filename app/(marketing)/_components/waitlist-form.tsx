"use client";

import { Check } from "lucide-react";
import { type SubmitEvent, useId, useState, useTransition } from "react";
import { joinWaitlistAction } from "../actions";

/**
 * The page's only action. Adds the email to the waitlist and, the first time,
 * sends an acknowledgement. A repeat sign-up shows the same success, so the
 * form never reveals whether an address is already listed.
 */
export function WaitlistForm({ className = "" }: { className?: string }) {
  const inputId = useId();
  const errorId = useId();
  const [email, setEmail] = useState("");
  // A field people never see or fill in. A bot that fills every input gives
  // itself away, and the server quietly ignores it.
  const [company, setCompany] = useState("");
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email || isPending) return;
    setError(null);
    startTransition(async () => {
      const result = await joinWaitlistAction(email, company);
      if (result.ok) setJoined(true);
      else setError(result.error);
    });
  }

  if (joined) {
    return (
      <p
        className={`flex min-h-12 items-center gap-2.5 border border-line px-4 py-3 text-sm text-fg ${className}`}
      >
        <Check size={14} className="shrink-0 text-accent" />
        You&rsquo;re on the list. Check your inbox for a note from us.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className={`flex flex-col ${className}`}>
      <label htmlFor={inputId} className="sr-only">
        Email address
      </label>
      <input
        type="text"
        name="company"
        value={company}
        onChange={(e) => setCompany(e.target.value)}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="absolute -left-[9999px] h-px w-px opacity-0"
      />
      {/* Stacked on mobile, so the field must not take `flex-1` until the
          row direction makes that a width rather than a height. */}
      <div className="flex flex-col gap-px sm:flex-row">
        <input
          id={inputId}
          type="email"
          required
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          placeholder="a.lovelace@turing.com"
          autoComplete="email"
          className="h-12 w-full min-w-0 border border-line bg-bg px-4 text-sm text-fg outline-none transition-colors placeholder:text-fg/40 focus:border-line-strong sm:flex-1"
        />
        <button
          type="submit"
          disabled={isPending}
          className="h-12 shrink-0 cursor-pointer bg-fg px-6 text-sm font-medium text-bg transition-opacity hover:opacity-85 disabled:cursor-default disabled:opacity-60"
        >
          {isPending ? "Joining…" : "Join the waitlist"}
        </button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-2 text-xs text-red-500">
          {error}
        </p>
      )}
    </form>
  );
}
