// Numbered citations: a superscript number in the text, and the source it
// stands for in the section's right margin (Section's `sources`). Each
// number links to its source, and each source links back to where it is
// cited. Ids carry the section's prefix, so two sections can both cite a
// "1".

export type Source = {
  /**
   * Authors, title, and date, such as `E. Lu, S. Alberti, "FrontierCode
   * 1.1," July 2026.` The link is separate.
   */
  citation: string;
  /** Where the source can be read. Shown without its scheme. */
  url?: string;
};

function sourceId(prefix: string, n: number) {
  return `${prefix}-source-${n}`;
}

function citeId(prefix: string, n: number) {
  return `${prefix}-cite-${n}`;
}

/** A superscript citation number, linked to its source in the margin. */
export function Cite({ prefix, n }: { prefix: string; n: number }) {
  return (
    <sup className="site-cite">
      <a
        id={citeId(prefix, n)}
        href={`#${sourceId(prefix, n)}`}
        aria-label={`Source ${n}`}
      >
        {n}
      </a>
    </sup>
  );
}

/**
 * A section's sources, for Section's `sources` margin. Numbered from 1, or
 * by `numbers` when the page numbers its references once for every section,
 * as a paper does.
 */
export function SourceList(
  { prefix, sources, numbers }: {
    prefix: string;
    sources: Source[];
    /** Each source's number, in order, when they don't run from 1. */
    numbers?: number[];
  },
) {
  return (
    <ol className="space-y-3">
      {sources.map((source, i) => {
        const n = numbers?.[i] ?? i + 1;
        return (
          <li key={n} id={sourceId(prefix, n)} className="site-source">
            <a
              href={`#${citeId(prefix, n)}`}
              className="site-source-number"
              aria-label={`Back to citation ${n}`}
            >
              {n}
            </a>
            <span>
              {source.citation} {source.url && <SourceLink url={source.url} />}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function SourceLink({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="site-source-link"
    >
      {displayUrl(url)}
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/** A URL as people write it: no scheme, no "www.", no trailing slash. */
export function displayUrl(url: string) {
  return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}
