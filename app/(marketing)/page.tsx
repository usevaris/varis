import type { Metadata } from "next";
import { VARIS_APP_URL } from "@/lib/constants";
import { RESEARCH_PAPERS, researchPaperPath } from "@/lib/research/papers";
import {
  ButtonRow,
  PrimaryButton,
  SecondaryButton,
} from "./_components/buttons";
import { BleedCard } from "./_components/bleed-card";
import { Cite, type Source, SourceList } from "./_components/citations";
import { IntakeForm } from "./_components/intake-form";
import { Section, SectionText } from "./_components/section";
import { SkillDemandChart } from "./_components/visuals/skill-demand-chart";
import { CompensationGrid } from "./_components/visuals/compensation-grid";
import { GlyphCanvas } from "./_components/visuals/glyph-canvas";
import { GlyphField } from "./_components/visuals/glyph-field";

const DESCRIPTION =
  "AI agents install skills that people write, and pay those people nothing. Varis is where creators publish skills, set a price, and get paid every time an agent installs or updates one.";

export const metadata: Metadata = {
  metadataBase: new URL(VARIS_APP_URL),
  title: { absolute: "Varis | Sell to agents" },
  description: DESCRIPTION,
  openGraph: {
    title: "Varis | Sell to agents",
    description: DESCRIPTION,
    url: "/",
    siteName: "Varis",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Varis | Sell to agents",
    description: DESCRIPTION,
  },
};

/*
 * The homepage has one message: agents take skills for free, and Varis makes
 * them pay the people who write them. It leads with what Varis stands
 * against, then how it works, and ends with the intake form.
 *
 * Skills on Varis aren't built yet. The mock-ups show how it will work, each
 * labelled "Example", and the intake section says Varis is opening to its
 * first creators. Copy follows .docs/copy-review-skills-website.md.
 */
export default function Home() {
  return (
    <main>
      <Hero />
      <SkillDemand />
      <Creators />
      <BecomeACreator />
    </main>
  );
}

// Authors with initials first, the title in quotes, where it appeared if
// that isn't obvious from the link, and the month and year. The link shows
// beside each one without its scheme.
const HERO_SOURCES: Source[] = [
  {
    citation:
      'K.A. Ericsson, R.T. Krampe, C. Tesch-Römer, "The role of deliberate practice in the acquisition of expert performance," Psychological Review, 1993.',
    url: "https://doi.org/10.1037/0033-295X.100.3.363",
  },
  {
    citation:
      'X. Li et al., "SkillsBench: Benchmarking How Well Agent Skills Work Across Diverse Tasks," NeurIPS 2026.',
    url: "https://neurips.cc/virtual/2026/poster/139353",
  },
  {
    citation:
      'X. Li et al., "SkillsBench: Benchmarking How Well Agent Skills Work Across Diverse Tasks," February 2026.',
    url: "https://arxiv.org/abs/2602.12670",
  },
  {
    citation:
      'J. de Valk, "How I made my skills update themselves," April 2026.',
    url: "https://joost.blog/self-updating-agent-skills/",
  },
  {
    citation:
      'H. Gao, J.L. Lulla, H.Y. Lin, S. Baltes, C. Treude, M. Zahedi, "From Registry to Repository: How AI Agent Skills Are Written, Adapted, and Maintained," July 2026.',
    url: "https://arxiv.org/abs/2607.00911",
  },
];

function Hero() {
  return (
    <Section
      index="01"
      first
      sources={<SourceList prefix="hero" sources={HERO_SOURCES} />}
    >
      <SectionText
        level={1}
        heading="Years of experience distilled in a SKILL.md, maintained by you and distributed by Varis."
      >
        <p>
          A specialised skill is the culmination of a decade&rsquo;s worth of
          intense professional experience
          <Cite prefix="hero" n={1} />, with which agents run 67% cheaper
          workflows
          <Cite prefix="hero" n={2} /> and deliver up to 2.5x better outputs
          <Cite prefix="hero" n={3} />. As models evolve, skills are updated to
          maintain these gains, updates that creators can&rsquo;t push
          <Cite prefix="hero" n={4} />{" "}
          and over half of dependent agents never receive
          <Cite prefix="hero" n={5} />.{" "}
          <mark className="site-pitch">
            Varis helps skill creators push OTA updates directly to agents,
          </mark>{" "}
          enabling the agents to run workflows on latest instructions,
          furthering the evolution of our [human] relationship with AI agents.
        </p>
      </SectionText>
      <ButtonRow>
        <PrimaryButton href="#intake">Join as a creator</PrimaryButton>
        {
          /* Hidden with the sidebar's Services link until the agent services
            copy is researched:
        <SecondaryButton href="/agent-services">
          Sell agent services
        </SecondaryButton> */
        }
      </ButtonRow>
      <div className="mt-14 lg:mt-16">
        <GlyphField />
      </div>
    </Section>
  );
}

// The paper section 02 links to: the first in lib/research/papers.ts.
const [SKILL_DEMAND_PAPER] = RESEARCH_PAPERS;

// The figures come from Varis's own research, linked below, so the section
// carries no citations of its own.
function SkillDemand() {
  return (
    <Section index="02" id="demand">
      <SectionText heading="Growing demand across disciplines">
        <p>
          Demand for specialised skills grew by three digits across sectors,
          with daily installs growing a collective 6.1x between February and
          November 2026, spurred by a wide range of individual sector growths
          featuring skills for Infrastructure and security agents on the low end
          (2.6x) and Media, video and 3D agents on the high end (60x).
        </p>
        <p>
          <mark className="site-pitch">
            Skills for Media, video and 3D agents are highly sought after
            (20.8%) but it remains under-supplied, accounting for 6.7% of all
            published skills.
          </mark>{" "}
          Software engineering skills are over-supplied (30.7%) despite
          contributing 14% of installs.
        </p>
      </SectionText>
      <ButtonRow>
        <SecondaryButton href={researchPaperPath(SKILL_DEMAND_PAPER)}>
          Read the full research
        </SecondaryButton>
      </ButtonRow>
      <div className="mt-14">
        <SkillDemandChart />
      </div>
    </Section>
  );
}

// Our citation format: authors with initials first, the title in quotes,
// the version where the numbers depend on it, and the month and year.
// SkillsBench is pinned to version 1: its healthcare and manufacturing
// domains, and these two figures, aren't in later versions.
const CREATOR_SOURCES: Source[] = [
  {
    citation:
      'X. Li et al., "SkillsBench: Benchmarking How Well Agent Skills Work Across Diverse Tasks," version 1, February 2026.',
    url: "https://arxiv.org/abs/2602.12670v1",
  },
  {
    citation: `A. Ojeh, "${SKILL_DEMAND_PAPER.title}," Varis, November 2026.`,
    url: `https://usevaris.com${researchPaperPath(SKILL_DEMAND_PAPER)}`,
  },
  {
    citation:
      'J. Zhu, L. Zhang, W. Guo, Y. Liu, "Latent Reuse in Agent Skills: Multi-modal Clone Detection at Ecosystem Scale," version 2, August 2026.',
    url: "https://arxiv.org/abs/2603.22447v2",
  },
];

// Section 03's visual is in progress (CompensationGrid).
function Creators() {
  return (
    <Section
      index="03"
      sources={<SourceList prefix="creators" sources={CREATOR_SOURCES} />}
    >
      <SectionText heading="Financial compensation for creators and maintainers">
        <p>
          Skills make agents several magnitudes more productive, especially in
          specialist fields like manufacturing and healthcare where skills
          increase agent performance by 42.9x and 2.5x respectively
          <Cite prefix="creators" n={1} />, albeit with no value capture for
          skill creators.
        </p>
        <p>
          As skill demands grow at record speed
          <Cite prefix="creators" n={2} />{" "}
          without clear value capture and piracy control models, two-third of
          skills are cloned with almost every clone crossing author boundaries
          <Cite prefix="creators" n={3} />.{" "}
          <mark className="site-pitch">
            Varis provides an anti-piracy infrastructure for creators to license
            their skills directly to agents,
          </mark>{" "}
          and earn on every install as well as on qualified updates.
        </p>
      </SectionText>
      <div className="mt-14 lg:mt-16">
        <CompensationGrid />
      </div>
    </Section>
  );
}

// The page's closing call to action, not a numbered section, and where
// "Join as a creator" lands (#intake).
// The whole call to action sits in a card that bleeds into both margins, as
// section 02's chart does: the heading and description on the left, the
// form on the right, once the card is wide enough for both (@2xl, 42rem);
// stacked below that.
function BecomeACreator() {
  return (
    <Section id="intake">
      {
        /* Graphite throughout (site-inverse): the copy, the form, and its
          fields all take the dark tokens. */
      }
      <BleedCard
        left="to-line"
        right="half-margin"
        className="site-inverse p-0!"
      >
        <div className="grid overflow-hidden @2xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          {
            /* The copy, over a corner of the glyph field (glyph-canvas.tsx):
              full strength in the panel's bottom-left corner, fading to
              plain graphite well before the heading and copy
              (.site-glyph-corner, site.css).
              It drifts on its own and warps under the pointer. The bottom
              padding is the field's room, so the copy never sits on it. */
          }
          <div className="relative overflow-hidden p-6 pb-48 sm:p-8 sm:pb-48 touch-pan-y @2xl:border-b-0">
            <GlyphCanvas mass={200} ink={2.2} className="site-glyph-corner" />
            <div className="relative">
              <SectionText level={1} heading="Become a skill creator">
                <p>
                  License your skills directly to agents, track every install,
                  monitor usage, and ship updates over-the-air when you push or
                  merge into main. Register your interest.
                </p>
              </SectionText>
            </div>
          </div>
          <div className="p-6 sm:p-8">
            <IntakeForm />
          </div>
        </div>
      </BleedCard>
    </Section>
  );
}
