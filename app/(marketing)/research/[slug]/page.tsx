import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VARIS_APP_URL } from "@/lib/constants";
import {
  findResearchPaper,
  RESEARCH_PAPERS,
  researchPaperPath,
} from "@/lib/research/papers";
import { ButtonRow, SecondaryButton } from "../../_components/buttons";
import { Section } from "../../_components/section";
import { PaperHeader } from "../_components/paper-header";
import { PAPER_BODIES } from "../_papers";

// One page per paper in lib/research/papers.ts, built at build time. Any
// other slug is a 404. A written paper's body comes from _papers; the
// rest show the stub.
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
  const Body = PAPER_BODIES[paper.slug];
  if (Body) return <Body paper={paper} />;
  return (
    <main>
      <Section index="01" first>
        <PaperHeader paper={paper} />
        <div className="site-body mt-8 max-w-[42rem]">
          <p>{paper.summary}</p>
        </div>
        <ButtonRow>
          <SecondaryButton href="/research">All research</SecondaryButton>
        </ButtonRow>
      </Section>
    </main>
  );
}
