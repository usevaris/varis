"use client";

import { Check } from "lucide-react";
import { type SubmitEvent, useId, useState } from "react";

/**
 * The page's only action. There is no waitlist store yet, so the submission is
 * acknowledged locally; wiring it to a server action later is a change to
 * `handleSubmit` alone.
 */
export function WaitlistForm({ className = "" }: { className?: string }) {
  const inputId = useId();
  const [email, setEmail] = useState("");
  const [joined, setJoined] = useState(false);

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email) return;
    setJoined(true);
  }

  if (joined) {
    return (
      <p
        className={`flex min-h-12 items-center gap-2.5 border border-line px-4 py-3 text-sm text-fg ${className}`}
      >
        <Check size={14} className="shrink-0 text-accent" />
        You&rsquo;re on the list. We&rsquo;ll write once, when the API opens.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className={`flex flex-col ${className}`}>
      <label htmlFor={inputId} className="sr-only">
        Email address
      </label>
      {/* Stacked on mobile, so the field must not take `flex-1` until the
          row direction makes that a width rather than a height. */}
      <div className="flex flex-col gap-px sm:flex-row">
        <input
          id={inputId}
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="a.lovelace@turing.com"
          autoComplete="email"
          className="h-12 w-full min-w-0 border border-line bg-bg px-4 text-sm text-fg outline-none transition-colors placeholder:text-fg/40 focus:border-line-strong sm:flex-1"
        />
        <button
          type="submit"
          className="h-12 shrink-0 cursor-pointer bg-fg px-6 text-sm font-medium text-bg transition-opacity hover:opacity-85"
        >
          Join the waitlist
        </button>
      </div>
    </form>
  );
}
