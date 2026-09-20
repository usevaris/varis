import type { ReactNode } from "react";

// A small status pill. InvocationStatusCell covers invocation status with a
// coloured dot; this is the general form, for enums that need a tone and,
// where the label alone could mislead, a tooltip.

export type BadgeTone = "neutral" | "positive" | "warning" | "critical";

const TONE_STYLES: Record<BadgeTone, string> = {
  neutral: "bg-fg/8 text-fg/70",
  positive: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
  warning: "bg-amber-500/12 text-amber-700 dark:text-amber-500",
  critical: "bg-red-500/12 text-red-700 dark:text-red-400",
};

export function Badge({
  tone = "neutral",
  title,
  children,
}: {
  tone?: BadgeTone;
  /** Native tooltip, for a label that needs a sentence to be unambiguous. */
  title?: string;
  children: ReactNode;
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${
        TONE_STYLES[tone]
      } ${title ? "cursor-help" : ""}`}
    >
      {children}
    </span>
  );
}
