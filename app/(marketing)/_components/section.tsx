import type { ReactNode } from "react";

/**
 * One numbered section of a page. On a wide screen the number sits in its
 * own narrow column, ruled off from the content, so the numbers line up down
 * the page. On a phone the number sits above the content.
 */
export function Section({
  index,
  id,
  children,
  first = false,
}: {
  /** Two digits, such as "01". */
  index: string;
  id?: string;
  children: ReactNode;
  /** The first section clears the space the sidebar leaves above its logo. */
  first?: boolean;
}) {
  return (
    <section id={id} className="lg:grid lg:grid-cols-[4.5rem_minmax(0,1fr)]">
      <div
        aria-hidden
        className={`hidden border-r border-line text-right text-[12px] text-muted tabular-nums lg:block ${
          first ? "site-tick-right relative pt-38" : "pt-[6.6rem]"
        }`}
      >
        <span className="pr-4">{index}</span>
      </div>
      <div
        className={`min-w-0 px-4 sm:px-8 lg:px-12 ${
          first ? "pt-12 pb-20 sm:pt-16 lg:pt-36 lg:pb-24" : "py-16 sm:py-20 lg:py-24"
        }`}
      >
        <p aria-hidden className="mb-4 text-[12px] text-muted tabular-nums lg:hidden">
          {index}
        </p>
        {children}
      </div>
    </section>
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
