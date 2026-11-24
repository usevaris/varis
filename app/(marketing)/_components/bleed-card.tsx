import type { ReactNode } from "react";

/** How far the card runs left on a wide screen. */
export type BleedLeft = "into-margin" | "to-line";

/** How far the card runs right on a wide screen. */
export type BleedRight = "into-margin" | "half-margin" | "to-line" | "to-edge";

// Where a card meets a grid line, it drops its own border on that side, so
// the line isn't drawn twice.
const LEFT_BLEED: Record<BleedLeft, string> = {
  // Past the content's 3rem padding and halfway into the number margin
  // (1.75rem of its 3.5rem).
  "into-margin": "lg:-ml-[4.75rem]",
  // Past the padding to the number margin's line and no further.
  "to-line": "lg:-ml-12 lg:border-l-0",
};

const RIGHT_BLEED: Record<BleedRight, string> = {
  // Past the content's 3rem padding and 15% into the sources margin, for a
  // section with no sources to cover.
  "into-margin": "lg:mr-[calc(-3rem-var(--sources-width)*0.15)]",
  // Past the padding and halfway across the sources margin, for a section
  // with no sources that wants more width.
  "half-margin": "lg:mr-[calc(-3rem-var(--sources-width)*0.5)]",
  // Past the padding to the sources margin's line and no further, for a
  // section whose sources sit in that margin.
  "to-line": "lg:-mr-12 lg:border-r-0",
  // Through the sources margin to the frame's outer line, for a section
  // that has no sources and can use the margin's width.
  "to-edge": "lg:mr-[calc(-3rem-var(--sources-width))] lg:border-r-0",
};

/**
 * A bordered card for a section's visual or call to action. On a wide
 * screen it runs past the content column into the margins, as far as
 * `left` and `right` say. It sits above the margins, so the sticky section
 * number slides under it as the section scrolls. The page's own colour, but
 * solid: only the border sets it apart, and nothing shows through. On a
 * phone it keeps to the content column.
 *
 * A container, so what's inside can lay out by the card's width
 * (@2xl: and the like) rather than the window's.
 */
export function BleedCard({
  children,
  className = "",
  left = "into-margin",
  right = "into-margin",
}: {
  children: ReactNode;
  className?: string;
  left?: BleedLeft;
  right?: BleedRight;
}) {
  return (
    <div
      className={`@container relative z-10 border border-line bg-page p-5 sm:p-7 ${LEFT_BLEED[left]} ${RIGHT_BLEED[right]} ${className}`}
    >
      {children}
    </div>
  );
}
