"use client";

import { useEffect, useRef, useState } from "react";
import { FloatingTooltip } from "@/app/_shared/components/tooltip";

// The square at the start of a table row, saying the row's status in colour.
// Hovering it says the same in words.
//
// With progressPercent, a running call fills the square clockwise from
// twelve o'clock, the square form of a progress ring: the filled part in
// the tone, the rest of the square a faint track of it.

export type StatusTone = "warning" | "success" | "danger";

const TONE_COLOURS: Record<StatusTone, string> = {
  warning: "var(--color-warning)",
  success: "var(--color-success)",
  danger: "var(--color-danger)",
};

export function StatusIndicator({
  tone,
  label,
  progressPercent = null,
}: {
  tone: StatusTone;
  label: string;
  progressPercent?: number | null;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);

  // A fixed tooltip would drift from its square on scroll, so it goes.
  useEffect(() => {
    if (!anchor) return;
    const hide = () => setAnchor(null);
    window.addEventListener("scroll", hide, { capture: true, once: true });
    return () => window.removeEventListener("scroll", hide, { capture: true });
  }, [anchor]);

  return (
    // The padding widens what the pointer can hit to 16 px; the negative
    // margin keeps the row's layout as it was.
    <span
      ref={ref}
      role="img"
      aria-label={label}
      onMouseEnter={() => setAnchor(ref.current?.getBoundingClientRect() ?? null)}
      onMouseLeave={() => setAnchor(null)}
      className="-m-1 shrink-0 p-1"
    >
      <span
        className="block h-2 w-2"
        style={{ background: fill(tone, progressPercent) }}
      />
      {anchor && <FloatingTooltip label={label} anchor={anchor} />}
    </span>
  );
}

function fill(tone: StatusTone, progressPercent: number | null): string {
  const colour = TONE_COLOURS[tone];
  if (progressPercent === null) return colour;
  const degrees = Math.min(Math.max(progressPercent, 0), 100) * 3.6;
  const track = `color-mix(in srgb, ${colour} 25%, transparent)`;
  return `conic-gradient(${colour} ${degrees}deg, ${track} ${degrees}deg)`;
}
