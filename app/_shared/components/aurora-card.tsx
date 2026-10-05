import type { ReactNode } from "react";

/**
 * A card with the spectrum border and a soft aurora behind it, for an
 * explanation that should catch the eye without shouting, such as the "About"
 * note on an empty page.
 *
 * Two boxes, because a glow at z-index -1 inside the card itself would paint
 * over the card's own background. The outer box isolates, so the glow stays
 * behind the card and in front of the page. Pass layout classes (width,
 * margins, alignment) as className, and the card's padding as cardClassName.
 */
export function AuroraCard({
  className,
  cardClassName = "flex flex-col gap-2 rounded-2xl p-4",
  children,
}: {
  className?: string;
  /**
   * The card's own shape, padding, and layout, for content that isn't a
   * note. The spectrum border follows whatever radius this gives it.
   */
  cardClassName?: string;
  children: ReactNode;
}) {
  return (
    <div className={`relative isolate ${className ?? ""}`}>
      <div aria-hidden="true" className="card-aurora" />
      <div className={`spectrum-border bg-bg shadow-sm ${cardClassName}`}>
        {children}
      </div>
    </div>
  );
}
