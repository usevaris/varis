import type { ReactNode } from "react";

/**
 * The website's one column: 1,280 pixels (max-w-7xl) wide at most, with a 16-pixel
 * gutter on phones that widens with the screen. Every section sits in one,
 * so their edges line up the length of the page.
 */
export function Container({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 ${className}`}>
      {children}
    </div>
  );
}
