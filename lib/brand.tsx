import Image from "next/image";

// The Varis brand mark, in one place. Every page that shows the logo calls
// getLogo, so changing the mark is a change to this file only.
//
// The forms, served as-is from public/brand:
// - The horizontal lockup (copied from .brand/01-logo/lockup-horizontal).
//   The wordmark is graphite on light and white on dark, so each scheme
//   gets its own file.
// - The mark alone, in one ink (copied from .brand/01-logo/mark): black on
//   light, white on dark. The website uses it to keep orange for what the
//   visitor can act on. A graphite version (graphite-900, a touch softer
//   than black) sits alongside other graphite marks, as in section 03's
//   visual.
// Emails link the PNG of the lockup (lib/email/*).

export type LogoSize = "sm" | "md" | "lg";

export type LogoForm = "lockup" | "mark" | "mark-graphite";

// Heights in pixels. The smallest keeps the lockup at or above the brand's
// 96px minimum width.
const HEIGHTS: Record<LogoSize, number> = { sm: 24, md: 28, lg: 32 };

// Each form's artboard, width over height, from the SVG's viewBox.
const ASPECTS: Record<LogoForm, number> = { lockup: 324.73 / 89.2, mark: 1, "mark-graphite": 1 };

const SOURCES: Record<LogoForm, { light: string; dark: string }> = {
  lockup: {
    light: "/brand/varis-lockup-colour.svg",
    dark: "/brand/varis-lockup-reverse.svg",
  },
  mark: { light: "/brand/varis-mark-black.svg", dark: "/brand/varis-mark-white.svg" },
  "mark-graphite": {
    light: "/brand/varis-mark-graphite.svg",
    dark: "/brand/varis-mark-white.svg",
  },
};

/**
 * The Varis logo: the lockup at `md` by default. Pass `form: "mark"` for the
 * mark alone, and `scheme: "light"` on a page that is always light, such as
 * the website, so the dark-scheme file never shows.
 */
export function getLogo(
  size: LogoSize = "md",
  {
    scheme = "auto",
    form = "lockup",
  }: { scheme?: "auto" | "light"; form?: LogoForm } = {},
) {
  // The lockup draws a little large for its box, so it sits 4px under it.
  const height = form === "lockup" ? HEIGHTS[size] - 4 : HEIGHTS[size];
  const width = Math.round(height * ASPECTS[form]);
  const { light, dark } = SOURCES[form];
  const lightImage = (
    <Image
      src={light}
      alt="Varis"
      width={width}
      height={height}
      unoptimized
      className={`block shrink-0 ${scheme === "auto" ? "dark:hidden" : ""}`}
    />
  );
  if (scheme === "light") return lightImage;
  return (
    <>
      {lightImage}
      <Image
        src={dark}
        alt="Varis"
        width={width}
        height={height}
        unoptimized
        className="hidden shrink-0 dark:block"
      />
    </>
  );
}
