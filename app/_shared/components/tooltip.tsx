"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

// One look for every tooltip in the app: the sidebar's footer buttons set it.
// Two ways to place it:
//
//   Tooltip          CSS only, inside a `group relative` parent. For
//                    controls nothing clips, like the sidebar footer.
//   FloatingTooltip  Drawn on the page itself, above a measured anchor. For
//                    anything inside a table cell, which clips its overflow.

const TOOLTIP_SURFACE =
  "pointer-events-none whitespace-nowrap bg-fg px-2 py-1 text-xs font-medium text-bg";

/**
 * A label above its parent, shown on hover and keyboard focus. For sighted
 * users only; the parent's aria-label speaks for it. `start` lines it up with
 * the parent's left edge, for a control at a container's edge.
 */
export function Tooltip(
  { label, align = "center" }: { label: string; align?: "center" | "start" },
) {
  return (
    <span
      aria-hidden
      className={`${TOOLTIP_SURFACE} absolute bottom-full mb-2 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 ${
        align === "start" ? "left-0" : "left-1/2 -translate-x-1/2"
      }`}
    >
      {label}
    </span>
  );
}

/** Gap between the anchor's top edge and the tooltip, in pixels (mb-2). */
const GAP_PX = 8;

/**
 * A label above `anchor`, centred on it, drawn on document.body so no
 * clipping parent can cut it off. Fades in like Tooltip.
 */
export function FloatingTooltip(
  { label, anchor }: { label: string; anchor: DOMRect },
) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  return createPortal(
    <span
      aria-hidden
      style={{
        top: anchor.top - GAP_PX,
        left: anchor.left + anchor.width / 2,
      }}
      className={`${TOOLTIP_SURFACE} fixed z-50 -translate-x-1/2 -translate-y-full transition-opacity duration-150 ${
        shown ? "opacity-100" : "opacity-0"
      }`}
    >
      {label}
    </span>,
    document.body,
  );
}
