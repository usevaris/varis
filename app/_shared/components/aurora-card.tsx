import type { ReactNode } from "react";

/**
 * A card with the spectrum border and a soft aurora behind it, for an
 * explanation that should catch the eye without shouting, such as the "About"
 * note on an empty page.
 *
 * Two boxes, because a glow at z-index -1 inside the card itself would paint
 * over the card's own background. The outer box isolates, so the glow stays
 * behind the card and in front of the page. Pass layout classes (width,
 * margins, alignment) as className.
 */
export function AuroraCard({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`relative isolate ${className ?? ""}`}>
      <div aria-hidden="true" className="card-aurora" />
      <div className="spectrum-border flex flex-col gap-2 rounded-2xl bg-bg p-4 shadow-sm">
        {children}
      </div>
    </div>
  );
}
