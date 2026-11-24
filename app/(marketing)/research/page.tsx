import type { Metadata } from "next";
import Link from "next/link";
import { VARIS_APP_URL } from "@/lib/constants";
import { RESEARCH_PAPERS, researchPaperPath } from "@/lib/research/papers";
import { Section, SectionText } from "../_components/section";

const DESCRIPTION =
  "Varis builds the infrastructure for agent-to-agent and human-to-agent commerce. Our research measures how this emerging market behaves: where demand is growing, who supplies it, and where value is lost. We publish what we find, including what doesn't flatter the market or us.";

export const metadata: Metadata = {
  metadataBase: new URL(VARIS_APP_URL),
  title: { absolute: "Research | Varis" },
  description:
    "Published papers by Varis on agent-to-agent commerce and agent-to-human collaborations.",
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
        {
          /* Date on the left in mono, title and summary on the right. On a
            phone the date sits above the title. */
        }
        <ul className="mt-12 border-t border-line">
          {RESEARCH_PAPERS.map((paper) => (
            <li key={paper.slug} className="border-b border-line">
              <Link
                href={researchPaperPath(paper)}
                className="group hover:bg-fg/2 grid gap-2 py-6 sm:grid-cols-[8rem_1fr] sm:gap-4"
              >
                <p className="font-mono text-[13px] text-muted tabular-nums sm:pt-1.5">
                  {paper.draft ? "Coming soon" : paper.published}
                </p>
                <div>
                  <h2 className="text-[1.25rem] leading-snug font-normal tracking-[-0.01em] group-hover:text-link">
                    {paper.title}
                  </h2>
                  <p className="site-body mt-2">{paper.summary}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
    </main>
  );
}
