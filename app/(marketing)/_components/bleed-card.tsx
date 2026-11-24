import type { ReactNode } from "react";

/**
 * A bordered card for a section's visual or call to action. On a wide
 * screen it runs past the content column into both margins: left past the
 * content's 3rem padding and halfway into the number margin (1.75rem of its
 * 3.5rem), and right past the padding and 15% of the way into the sources
 * margin (--sources-width, site.css). It sits above both, so the sticky
 * section number slides under it as the section scrolls. The page's own
 * colour, but solid: only the border sets it apart, and nothing shows
 * through. On a phone it keeps to the content column.
 *
 * A container, so what's inside can lay out by the card's width
 * (@2xl: and the like) rather than the window's.
 */
export function BleedCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`@container relative z-10 border border-line bg-page p-5 sm:p-7 lg:-ml-[4.75rem] lg:mr-[calc(-3rem-var(--sources-width)*0.15)] ${className}`}
    >
      {children}
    </div>
  );
}
