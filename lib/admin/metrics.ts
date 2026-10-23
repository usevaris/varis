// Pure arithmetic for the admin portal. No I/O.

// The three proof points from "What the next stretch has to prove" in
// .docs/project.md.

/** A credit spent by someone who never published a service. */
export const OUTSIDE_SPENDERS_TARGET = 1;

/** Independent services running through the same infrastructure. */
export const INDEPENDENT_SERVICES_TARGET = 5;

/** A developer publishing a working service without help. */
export const SELF_SERVE_PUBLISHES_TARGET = 1;

export type ProofPointProgress = {
  value: number;
  target: number;
  met: boolean;
};

/** Where one proof point stands against its target. */
export function proofPointProgress(
  value: number,
  target: number,
): ProofPointProgress {
  return { value, target, met: value >= target };
}

/**
 * A bar's width as a whole percentage of the largest value: 0 to 100, and 0
 * when the largest is 0 so an empty chart draws no bars.
 */
export function barWidthPercent(value: number, max: number): number {
  if (max <= 0 || value <= 0) return 0;
  return Math.min(100, Math.round((value / max) * 100));
}
