import type { ReactNode } from "react";

/**
 * The frame for the legal pages: a title, the date the text last changed,
 * and the text itself in one readable column. The text's own h2, p, ul, and
 * a elements are styled here, so pasted content needs no classes.
 */
export function LegalDocument({
  title,
  updated,
  children,
}: {
  title: string;
  /** When the text last changed, written out, such as "October 16, 2026". */
  updated?: string;
  children: ReactNode;
}) {
  return (
    <main className="flex-1 px-4 pt-20 pb-28 sm:px-6 sm:pt-28">
      <article className="mx-auto max-w-[680px]">
        <h1 className="text-[2.5rem] leading-[1.08] font-medium tracking-[-0.03em] sm:text-5xl">
          {title}
        </h1>
        {updated && (
          <p className="mt-4 font-mono text-[13px] text-fg/50">
            Last updated {updated}
          </p>
        )}
        <div className="mt-12 text-[16px] leading-[1.7] text-fg/75 [&_a]:text-fg [&_a]:underline [&_a]:decoration-fg/25 [&_a]:underline-offset-[3px] hover:[&_a]:decoration-fg/60 [&_h2]:mt-12 [&_h2]:mb-4 [&_h2]:text-[1.375rem] [&_h2]:leading-snug [&_h2]:font-medium [&_h2]:tracking-[-0.015em] [&_h2]:text-fg [&_li]:mt-2 [&_p]:mt-4 [&_strong]:font-medium [&_strong]:text-fg [&_ul]:mt-4 [&_ul]:list-disc [&_ul]:pl-5">
          {children}
        </div>
      </article>
    </main>
  );
}
