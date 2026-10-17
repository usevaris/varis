/**
 * The frame for a legal page: its title, the date the text last changed,
 * and the text itself in one readable column. The text arrives as HTML
 * rendered from a Markdown file (lib/legal/documents.ts), and .legal-prose
 * in site.css styles every element Markdown produces.
 */
export function LegalDocument({
  title,
  updated,
  html,
}: {
  title: string;
  /** When the text last changed, written out, such as "October 17, 2026". */
  updated?: string;
  html: string;
}) {
  return (
    <main className="flex-1 px-4 pt-20 pb-28 sm:px-6 sm:pt-28">
      <article className="mx-auto max-w-[680px]">
        <h1 className="text-[2.5rem] leading-[1.08] font-medium tracking-[-0.03em] sm:text-5xl">
          {title}
        </h1>
        {updated && <p className="mt-4 text-[14px] text-ink-2">Last updated {updated}</p>}
        <div
          className="legal-prose mt-12"
          // Our own committed Markdown, rendered at build time. Never user input.
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </article>
    </main>
  );
}
