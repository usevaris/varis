import Image from "next/image";

// The Varis brand mark, in one place. Every page that shows the logo calls
// getLogo, so changing the mark is a change to this file only.
//
// The logo is the brand's horizontal lockup, served as-is from public/brand
// (copied from .brand/01-logo/lockup-horizontal). The wordmark is graphite
// on light and white on dark, so each scheme gets its own file. Emails link
// the PNG of the same lockup (lib/email/*).

export type LogoSize = "sm" | "md" | "lg";

// Heights in pixels. The smallest keeps the lockup at or above the brand's
// 96px minimum width.
const HEIGHTS: Record<LogoSize, number> = { sm: 24, md: 28, lg: 32 };

// The lockup's artboard, from the SVG's viewBox.
const ASPECT = 324.73 / 89.2;

/**
 * The Varis logo. `md` by default. Pass `scheme: "light"` on a page that is
 * always light, such as the website, so the reverse lockup never shows.
 */
export function getLogo(
  size: LogoSize = "md",
  { scheme = "auto" }: { scheme?: "auto" | "light" } = {},
) {
  const height = HEIGHTS[size];
  const width = Math.round(height * ASPECT);
  const colour = (
    <Image
      src="/brand/varis-lockup-colour.svg"
      alt="Varis"
      width={width -4}
      height={height-4}
      unoptimized
      className={`block shrink-0 ${scheme === "auto" ? "dark:hidden" : ""}`}
    />
  );
  if (scheme === "light") return colour;
  return (
    <>
      {colour}
      <Image
        src="/brand/varis-lockup-reverse.svg"
        alt="Varis"
        width={width}
        height={height}
        unoptimized
        className="hidden shrink-0 dark:block"
      />
    </>
  );
}
