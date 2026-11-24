// Varis's research papers, for /research and /research/<slug>. One entry per
// paper, newest first. A draft is a stub: its page exists so links to it
// work, but it says the paper is coming and asks search engines not to
// index it.

export type ResearchPaper = {
  slug: string;
  title: string;
  author: string;
  /** One or two sentences for the list and the page's description. */
  summary: string;
  /** When it was published, written out, such as "2026.11.23". */
  published?: string;
  draft?: boolean;
};

export const RESEARCH_PAPERS: ResearchPaper[] = [
  {
    slug: "agent-skills-supply-chain",
    title: "The agent skills supply chain: demand, supply and the update gap",
    author: "Augustine Ojeh",
    summary:
      "We traced the git history of 703,225 skill files and matched it against 226 days of install data. Demand is growing fast, supply is aimed at the wrong sectors, and the skills agents install most are the ones whose copies fall furthest behind.",
    published: "2026.11.23",
    draft: false,
  },
];

export function findResearchPaper(slug: string): ResearchPaper | undefined {
  return RESEARCH_PAPERS.find((paper) => paper.slug === slug);
}

export function researchPaperPath(paper: Pick<ResearchPaper, "slug">): string {
  return `/research/${paper.slug}`;
}
