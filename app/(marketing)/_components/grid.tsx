import type { ReactNode } from "react";

/**
 * The marketing page is drawn on a single ruled frame: one centred column,
 * hairlines on its left and right edges, and a hairline under every section.
 * Because every section repeats the same frame, the two vertical rules read as
 * one continuous pair running the length of the page.
 */
const FRAME = "relative mx-auto w-full max-w-[1280px] border-x border-line";

export function Section({
  id,
  children,
  className = "",
}: {
  id?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={`relative border-b border-line ${className}`}>
      <div className={FRAME}>{children}</div>
    </section>
  );
}

/**
 * The ruled surface behind a section. Purely decorative, and masked by one of
 * the `grid-fade-*` classes so it never fights the text sitting on it.
 */
export function GridField({ fade = "hero" }: { fade?: "hero" | "center" }) {
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute inset-0 grid-field grid-fade-${fade}`}
    />
  );
}

/**
 * A surveyor's mark on a grid intersection. Positioned by the caller with
 * `top`/`left`-style utilities; it centres itself on whatever point it is
 * given.
 */
export function Mark({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute z-10 h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 ${className}`}
    >
      <span className="absolute top-1/2 left-0 h-px w-full -translate-y-1/2 bg-line-strong" />
      <span className="absolute top-0 left-1/2 h-full w-px -translate-x-1/2 bg-line-strong" />
    </span>
  );
}

/** The small monospaced kicker that names a section. */
export function Label({
  index,
  children,
}: {
  index?: string;
  children: ReactNode;
}) {
  return (
    <p className="flex items-center gap-2.5 font-mono text-[11px] tracking-[0.18em] text-fg/45 uppercase">
      {index && <span className="text-fg/30">{index}</span>}
      {children}
    </p>
  );
}

/**
 * One cell of a section's inner grid. Cells carry their own top and left rules
 * so a wrapping grid stays ruled at every breakpoint without the caller
 * counting columns.
 */
export function Cell({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`grid-cell relative -mt-px -ml-px border-t border-l border-line p-6 sm:p-8 ${className}`}
    >
      {children}
    </div>
  );
}
