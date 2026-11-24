import type { ResearchPaper } from "@/lib/research/papers";

/**
 * A paper's title and byline: the author and the date it was published,
 * or that it is in draft. For the first section of a paper's page.
 */
export function PaperHeader({ paper }: { paper: ResearchPaper }) {
  return (
    <div className="max-w-[42rem]">
      <h1 className="site-display">{paper.title}</h1>
      <div className="mt-6 flex items-center justify-between gap-10 border-b border-line pb-5 text-xs uppercase tracking-wide">
        <p className="font-mono">By {paper.author}</p>
        <p className="font-mono tabular-nums">
          {paper.draft ? <span>In draft</span> : (
            paper.published && <span className="text-muted">{paper.published}</span>
          )}
        </p>
      </div>
    </div>
  );
}
