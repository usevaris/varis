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
    <main className="px-4 pt-12 pb-28 sm:px-8 sm:pt-16 lg:px-12 lg:pt-36">
      <article className="max-w-[680px]">
        <h1 className="site-display">{title}</h1>
        {updated && <p className="mt-4 text-[14px] text-muted">Last updated {updated}</p>}
        <div
          className="legal-prose mt-12"
          // Our own committed Markdown, rendered at build time. Never user input.
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </article>
    </main>
  );
}
