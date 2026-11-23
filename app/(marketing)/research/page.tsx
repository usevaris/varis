import type { Metadata } from "next";
import Link from "next/link";
import { VARIS_APP_URL } from "@/lib/constants";
import { RESEARCH_PAPERS, researchPaperPath } from "@/lib/research/papers";
import { Section, SectionText } from "../_components/section";

const DESCRIPTION =
  "Published papers by Varis on agent-to-agent commerce and collaborations.";

export const metadata: Metadata = {
  metadataBase: new URL(VARIS_APP_URL),
  title: { absolute: "Research | Varis" },
  description: DESCRIPTION,
  openGraph: {
    title: "Varis Research",
    description: DESCRIPTION,
    url: "/research",
  },
};

/** Every paper, newest first, from lib/research/papers.ts. */
export default function Research() {
  return (
    <main>
      <Section index="01" first>
        <SectionText level={1} heading="Research">
          <p>{DESCRIPTION}</p>
        </SectionText>
        <ul className="mt-12 max-w-[42rem] border-t border-line">
          {RESEARCH_PAPERS.map((paper) => (
            <li key={paper.slug} className="border-b border-line">
              <Link
                href={researchPaperPath(paper)}
                className="group block py-6"
              >
                <h2 className="site-title group-hover:text-link">
                  {paper.title}
                </h2>
                <p className="mt-2 text-[14px] leading-relaxed text-fg/70">
                  {paper.summary}
                </p>
                <p className="mt-3 text-[13px] text-muted">
                  {paper.draft ? "Coming soon" : paper.published}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
    </main>
  );
}
