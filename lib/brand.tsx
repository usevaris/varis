// The Varis brand mark, in one place. Every page that shows the logo calls
// getLogo, so changing the mark is a change to this file only.
//
// Today the logo is the wordmark: "varis" in bold, tight type, as on the
// website. Emails can't render React; lib/email/* writes the same wordmark
// in inline-styled HTML.

export type LogoSize = "sm" | "md" | "lg";

const SIZES: Record<LogoSize, string> = {
  sm: "text-xl",
  md: "text-2xl",
  lg: "text-3xl",
};

/** The Varis logo. `md` by default; the website's nav bar uses `lg`. */
export function getLogo(size: LogoSize = "md") {
  return (
    <span className={`${SIZES[size]} font-bold leading-snug tracking-tighter text-fg`}>
      varis
    </span>
  );
}
