import type { ReactNode } from "react";

/**
 * One numbered section of a page, in three columns on a wide screen: the
 * number in a narrow margin on the left, the content, and a wider margin
 * on the right for the sources behind the section's claims (--sources-width
 * in site.css). Each
 * margin is ruled off from the content, so numbers and sources line up down
 * the page.
 *
 * On a wide screen the number and the sources stick near the top of the
 * window while their section scrolls past, and leave with it, so the next
 * section's take their place. The heading scrolls with the content. Both
 * margins have the same bottom padding, so the two stop together.
 *
 * On a phone the number sits above the content and the sources below it,
 * and nothing sticks.
 *
 * A block that isn't a numbered section, such as the closing call to
 * action, leaves out `index`: it keeps the margins and their lines, with no
 * number and no content-start mark.
 */
export function Section({
  index,
  id,
  sources,
  children,
  first = false,
  tight = false,
}: {
  /** Two digits, such as "01". Left out for a block that isn't a section. */
  index?: string;
  id?: string;
  /** The references for the section's claims. Leave out until there are any. */
  sources?: ReactNode;
  children: ReactNode;
  /** The first section clears the space the sidebar leaves above its logo. */
  first?: boolean;
  /**
   * Less space above and below, for a long read such as a research paper,
   * whose sections follow on from each other. Not for the first section.
   */
  tight?: boolean;
}) {
  // The margins start a little under the content's top, so the 12px number
  // and the sources centre on the heading's first line: 0.6rem down for the
  // 32px title, 0.45rem for a 24px heading.
  // Written out with the lg: prefix too, for the sources margin, which also
  // shows on a phone: Tailwind only finds whole class names.
  // A tight section's content starts 3.5rem down instead of 6rem.
  const marginPadding = first
    ? "pt-[9.6rem] pb-24"
    : tight
    ? "pt-[3.95rem] pb-14"
    : "pt-[6.45rem] pb-24";
  const wideMarginPadding = first
    ? "lg:pt-[9.6rem] lg:pb-24"
    : tight
    ? "lg:pt-[3.95rem] lg:pb-14"
    : "lg:pt-[6.45rem] lg:pb-24";
  const contentPadding = first
    ? "pt-12 pb-20 sm:pt-16 lg:pt-36 lg:pb-24"
    : tight
    ? "py-10 sm:py-12 lg:py-14"
    : "py-16 sm:py-20 lg:py-24";
  return (
    <section
      id={id}
      className="site-section relative lg:grid lg:grid-cols-[var(--numbers-width)_minmax(0,1fr)_var(--sources-width)]"
    >
      <LineMarks first={first} tight={tight} numbered={!!index} hasSources={!!sources} />

      <div
        aria-hidden
        className={`hidden border-r border-line text-right text-[12px] text-muted tabular-nums lg:block ${marginPadding}`}
      >
        <span className="block pr-3 lg:sticky lg:top-8">{index}</span>
      </div>

      <div
        className={`min-w-0 px-4 sm:px-8 lg:px-12 ${contentPadding}`}
      >
        {index && (
          <p aria-hidden className="mb-4 text-[12px] text-muted tabular-nums lg:hidden">
            {index}
          </p>
        )}
        {children}
      </div>

      {/* Rendered once, so the sources' ids are unique: in the right margin
          on a wide screen, and under the content on a phone. */}
      <aside
        aria-label={sources ? `Sources for section ${index ?? ""}`.trim() : undefined}
        aria-hidden={sources ? undefined : true}
        className={`site-sources lg:block lg:border-l lg:border-line lg:px-4 ${wideMarginPadding} ${
          sources ? "-mt-8 px-4 pb-16 sm:px-8 lg:mt-0" : "hidden"
        }`}
      >
        {sources && <div className="site-sources-scroll lg:sticky lg:top-8">{sources}</div>}
      </aside>
    </section>
  );
}

/**
 * The marks on the two margin lines. The left line is the number column's
 * right border (--numbers-width in, less its 1px); the right line is the sources
 * column's left border (--sources-width from the right edge, less its 1px).
 *
 * - Line starts: short marks at the very top of the first section, where
 *   both lines begin, like the frame's own (site-tick).
 * - Content starts: a longer, darker mark just above where the section's
 *   content begins (6rem in, 3.5rem in a tight section, 9rem in the first). On the right line
 *   only when the section has sources.
 * - Line ends: short marks at the foot of the page's last section (site.css
 *   hides them on every other section).
 */
function LineMarks({
  first,
  tight,
  numbered,
  hasSources,
}: {
  first: boolean;
  tight: boolean;
  /** The content-start marks sit above a section's number, so need one. */
  numbered: boolean;
  hasSources: boolean;
}) {
  const left = "left-[calc(var(--numbers-width)-1px)]";
  const right = "right-[calc(var(--sources-width)-1px)]";
  // The 1.25rem mark ends 0.25rem above the content's top.
  const contentStart = first ? "top-[7.5rem]" : tight ? "top-[2rem]" : "top-[4.5rem]";
  return (
    <span aria-hidden className="hidden lg:contents">
      {first && (
        <>
          <span className={`site-tick-mark top-0 ${left}`} />
          <span className={`site-tick-mark top-0 ${right}`} />
        </>
      )}
      {numbered && (
        <span className={`site-tick-mark site-tick-mark-strong ${contentStart} ${left}`} />
      )}
      {numbered && hasSources && (
        <span className={`site-tick-mark site-tick-mark-strong ${contentStart} ${right}`} />
      )}
      <span className={`site-tick-mark site-tick-end-mark bottom-0 ${left}`} />
      <span className={`site-tick-mark site-tick-end-mark bottom-0 ${right}`} />
    </span>
  );
}

/** A section's heading and the paragraphs under it, in a readable column. */
export function SectionText({
  heading,
  level = 2,
  children,
}: {
  heading: ReactNode;
  /** The page's first section carries the h1. */
  level?: 1 | 2;
  children?: ReactNode;
}) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <div className="max-w-[42rem]">
      <Heading className={level === 1 ? "site-display" : "site-heading"}>{heading}</Heading>
      {children && <div className="site-body mt-6">{children}</div>}
    </div>
  );
}
