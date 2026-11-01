// What an agent hears about a call that's still running, and when to ask
// again. Pure: the row and the clock in, the answer out.

import type { InvocationRow } from "./errors";

/** Retry-After never goes below this, so a close ETA doesn't invite a flood. */
const MIN_RETRY_AFTER_SECONDS = 5;

/** Nor above this, so an agent hears about an early finish promptly. */
const MAX_RETRY_AFTER_SECONDS = 30;

export type InvocationProgress = {
  /** Whether the provider said it accepted the call and will finish later. */
  accepted: boolean;
  progressPercent: number | null;
  estimatedCompletionAt: string | null;
  /** The ETA in words, for example "about 12 minutes". */
  etaIn: string | null;
  providerMessage: string | null;
  retryAfterSeconds: number;
};

export function progressOf(
  row: InvocationRow,
  now: Date = new Date(),
): InvocationProgress {
  const secondsLeft = row.estimated_completion_at
    ? Math.ceil((Date.parse(row.estimated_completion_at) - now.getTime()) / 1000)
    : null;

  return {
    accepted: row.provider_accepted_at !== null,
    progressPercent: row.progress_percent,
    estimatedCompletionAt: row.estimated_completion_at,
    etaIn: secondsLeft === null ? null : describeTimeLeft(secondsLeft),
    providerMessage: row.provider_message,
    retryAfterSeconds: secondsLeft === null
      ? MAX_RETRY_AFTER_SECONDS
      : Math.min(
        Math.max(secondsLeft, MIN_RETRY_AFTER_SECONDS),
        MAX_RETRY_AFTER_SECONDS,
      ),
  };
}

/** Rounded to the unit an agent can act on: minutes, then hours. */
export function describeTimeLeft(seconds: number): string {
  if (seconds <= 0) return "past the provider's estimate";
  if (seconds <= 60) return "less than a minute";
  if (seconds < 3600) return `about ${plural(Math.round(seconds / 60), "minute")}`;
  return `about ${plural(Math.round(seconds / 3600), "hour")}`;
}

function plural(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}
