// Pure arithmetic and role logic behind the dashboard home. Kept out of the
// query layer so the rules can be tested without a Supabase client: these are
// the two things on the page that are easy to get quietly wrong.

import { ACTIVITY_WINDOW_DAYS } from "@/lib/constants";

export interface OwnerRoles {
  isConsumer: boolean;
  isProvider: boolean;
  /** Neither section applies: nothing created, nothing published. */
  isNew: boolean;
}

/**
 * Which sections the home page shows.
 *
 * An owner can be both, and most are only one. A consumer with no services
 * must never see an earnings panel reading $0.00, so this is driven by what
 * the owner actually has rather than by what the schema allows them to have.
 */
export function resolveRoles(counts: {
  agentCount: number;
  publishedServiceCount: number;
}): OwnerRoles {
  const isConsumer = counts.agentCount > 0;
  const isProvider = counts.publishedServiceCount > 0;
  return { isConsumer, isProvider, isNew: !isConsumer && !isProvider };
}

/**
 * Share of COMPLETED calls that succeeded, as a percentage.
 *
 * Processing rows are excluded from both sides: a call still in flight is not
 * yet a failure, and counting it as one makes a healthy service look broken
 * for as long as it is running. Returns null when nothing has completed, which
 * the caller renders as an empty state rather than as 0% or NaN%.
 */
export function successRate(counts: {
  successCount: number;
  failedCount: number;
}): number | null {
  const completed = counts.successCount + counts.failedCount;
  if (completed === 0) return null;
  return Math.round((counts.successCount / completed) * 100);
}

export function formatSuccessRate(rate: number | null): string {
  return rate === null ? "—" : `${rate}%`;
}

/** ISO timestamp for the start of the metrics window, for a gte filter. */
export function activityWindowStart(now: Date = new Date()): string {
  const start = new Date(now);
  start.setDate(start.getDate() - ACTIVITY_WINDOW_DAYS);
  return start.toISOString();
}
