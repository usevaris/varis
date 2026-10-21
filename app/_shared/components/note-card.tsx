import type { ReactNode } from "react";

/**
 * A bordered card for an explanation the reader may want, such as the
 * "About" note on an empty page. Quiet on purpose: no shadow, no colour,
 * separated from the page by its border and the surface. Pass layout
 * classes (width, margins, alignment) as className.
 */
export function NoteCard({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`flex flex-col gap-2 border border-line bg-bg p-4 ${
        className ?? ""
      }`}
    >
      {children}
    </div>
  );
}
