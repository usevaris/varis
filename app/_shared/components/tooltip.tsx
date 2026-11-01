"use client";

// One look for every tooltip in the app: the sidebar's footer buttons set it.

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
