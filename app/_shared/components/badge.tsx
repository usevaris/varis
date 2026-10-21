import type { ReactNode } from "react";

// A status chip, as the brand draws one: a fill tinted to 12%, a square dot,
// and a 45° chamfer on one corner. InvocationStatusCell covers invocation
// status with a dot alone; this is the general form, for enums that need a
// tone and, where the label alone could mislead, a tooltip.

export type BadgeTone = "neutral" | "positive" | "warning" | "critical";

const TONE_STYLES: Record<BadgeTone, string> = {
  neutral: "bg-fg/8 text-fg/70",
  positive: "bg-success/12 text-success",
  warning: "bg-warning/12 text-warning",
  critical: "bg-danger/12 text-danger",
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
      className={`chamfer inline-flex items-center gap-1.5 whitespace-nowrap py-1 pr-3 pl-2 text-xs font-medium ${
        TONE_STYLES[tone]
      } ${title ? "cursor-help" : ""}`}
    >
      <span aria-hidden className="size-1.5 shrink-0 bg-current" />
      {children}
    </span>
  );
}
