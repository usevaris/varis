import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VARIS_APP_URL } from "@/lib/constants";
import {
  findResearchPaper,
  RESEARCH_PAPERS,
  researchPaperPath,
} from "@/lib/research/papers";
import { ButtonRow, SecondaryButton } from "../../_components/buttons";
import { Section, SectionText } from "../../_components/section";

// One page per paper in lib/research/papers.ts, built at build time. Any
// other slug is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return RESEARCH_PAPERS.map((paper) => ({ slug: paper.slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/research/[slug]">): Promise<Metadata> {
  const paper = findResearchPaper((await params).slug);
  if (!paper) return {};
  return {
    metadataBase: new URL(VARIS_APP_URL),
    title: { absolute: `${paper.title} | Varis research` },
    description: paper.summary,
    openGraph: {
      title: paper.title,
      description: paper.summary,
      url: researchPaperPath(paper),
    },
    // A stub isn't worth a search result until the paper is on it.
    ...(paper.draft ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function ResearchPaperPage(
  { params }: PageProps<"/research/[slug]">,
) {
  const paper = findResearchPaper((await params).slug);
  if (!paper) notFound();
  return (
    <main>
      <Section index="01" first>
        <SectionText level={1} heading={paper.title}>
          <div className="flex items-center gap-10 pb-5 border-b border-line text-xs uppercase tracking-wide justify-between">
            <p className="font-mono">By {paper.author}</p>
            <p className="font-mono tabular-nums">
              {/* Spans: a p can't hold another p. */}
              {paper.draft ? <span>In draft</span> : (
                paper.published && (
                  <span className="text-muted">{paper.published}</span>
                )
              )}
            </p>
          </div>
          <p>{paper.summary}</p>
        </SectionText>
        <ButtonRow>
          <SecondaryButton href="/research">All research</SecondaryButton>
        </ButtonRow>
      </Section>
    </main>
  );
}
