import type { ReactNode } from "react";
import {
  ALL_SECTORS,
  KEY_FINDINGS,
  OWNER_MEASURES,
  SECTORS,
  sectorGrowth,
} from "@/lib/research/agent-skills-supply-chain";
import type { ResearchPaper } from "@/lib/research/papers";
import { ButtonRow, SecondaryButton } from "../../_components/buttons";
import { Cite, displayUrl, type Source, SourceList } from "../../_components/citations";
import { FigureTable } from "../../_components/figure-table";
import { Section, SectionText } from "../../_components/section";
import { multiple } from "../../_components/visuals/chart-format";
import { PaperHeader } from "../_components/paper-header";
import {
  ChangedByStarsChart,
  SupplyDemandChart,
} from "./agent-skills-supply-chain-charts";

// "The agent skills supply chain: demand, supply and the update gap", by
// section. The figures come from lib/research/agent-skills-supply-chain.ts.
//
// References are numbered once for the whole paper, as it prints them.
// Each section cites them by those numbers, and its margin lists only the
// ones it cites.

const REFERENCES: Source[] = [
  {
    citation: 'Anthropic, "Donating Agent Skills to the Agentic AI Foundation," October 2026.',
    url: "https://www.anthropic.com/news/donating-agent-skills-to-the-agentic-ai-foundation",
  },
  {
    citation: 'A. Charles, A. Qu, J. Hefner, "State of agent skills," Vercel, September 2026.',
    url: "https://vercel.com/blog/state-of-agent-skills",
  },
  {
    citation:
      'H. Gao, J.L. Lulla, H.Y. Lin, S. Baltes, C. Treude, M. Zahedi, "From Registry to Repository: How AI Agent Skills Are Written, Adapted, and Maintained," July 2026.',
    url: "https://arxiv.org/abs/2607.00911",
  },
  {
    citation:
      'F. Seddik, "Skill Constellations: Tracing the Supply Chain of Agent Skills on GitHub," October 2026.',
    url: "https://arxiv.org/abs/2610.11169",
  },
  {
    citation:
      'G. Destefanis, D. Graziotin, M. Vaccargiu, M. Ortu, "GitSkills: A Dataset of Agent Skills on GitHub," August 2026.',
    url: "https://arxiv.org/abs/2608.10906",
  },
  {
    citation: 'J. de Valk, "How I made my skills update themselves," April 2026.',
    url: "https://joost.blog/self-updating-agent-skills/",
  },
  {
    citation:
      'vishalsachdev, "skills-sh: Longitudinal analysis of skills.sh ecosystem," dataset, GitHub, 2026.',
    url: "https://github.com/vishalsachdev/skills-sh",
  },
];

/** A section's margin: the references it cites, by the paper's numbers. */
function References({ prefix, numbers }: { prefix: string; numbers: number[] }) {
  return (
    <SourceList
      prefix={prefix}
      sources={numbers.map((n) => REFERENCES[n - 1])}
      numbers={numbers}
    />
  );
}

/** Two or more citations at one point, such as "3, 4". */
function Cites({ prefix, numbers }: { prefix: string; numbers: number[] }) {
  return numbers.map((n, i) => (
    <span key={n}>
      {i > 0 && <sup className="site-cite">,</sup>}
      <Cite prefix={prefix} n={n} />
    </span>
  ));
}

/** Paragraphs after a table or chart, in the section's reading column. */
function Prose({ children }: { children: ReactNode }) {
  return <div className="site-body mt-10 max-w-[42rem]">{children}</div>;
}

function Code({ children }: { children: ReactNode }) {
  return <code className="font-mono text-[0.9em]">{children}</code>;
}

const count = (value: number) => value.toLocaleString("en-GB");

/** "+62%", or "−19%" with a true minus, so the column lines up. */
const change = (value: number) => `${value < 0 ? "−" : "+"}${Math.abs(value)}%`;

export function AgentSkillsSupplyChain({ paper }: { paper: ResearchPaper }) {
  return (
    <main>
      <Section index="01" first sources={<References prefix="intro" numbers={[1, 7]} />}>
        <PaperHeader paper={paper} />
        <div className="site-body mt-8 max-w-[42rem]">
          <p>
            Agent skills have become the standard way to package expertise for AI agents.
            More than 70 agent platforms support the format, and around a million skills
            have been published
            <Cite prefix="intro" n={1} />. We wanted to know whether the supply chain behind
            them works: whether creators supply what agents install, and whether the skills
            agents rely on stay current once they are installed.
          </p>
          <p>
            We traced the full git history of 703,225 <Code>SKILL.md</Code>{" "}
            files in 7,042 GitHub repositories and matched it against 226 days of skills.sh
            install data
            <Cite prefix="intro" n={7} />. Demand is growing fast, supply is aimed at the
            wrong sectors, and the skills agents install most are the ones whose copies fall
            furthest behind.
          </p>
        </div>
        <FigureTable
          caption="Key findings"
          className="mt-10 max-w-[42rem]"
          columns={[{ label: "Finding" }, { label: "Result", numeric: true }]}
          rows={KEY_FINDINGS.map((row) => [row.finding, row.result])}
        />
        <Prose>
          <p>
            The rest of this post covers demand, supply, updates, how enterprises and
            individuals differ, and how we measured it.
          </p>
        </Prose>
      </Section>

      <Section tight index="02" id="demand">
        <SectionText heading="Demand grew six-fold">
          <p>
            Excluding templated repositories, skills on the trending list drew 200,511
            installs a day in late February and 1,222,408 a day in November. Enterprises
            take 60.5% of recent installs, even though individuals own 77% of the
            repositories. Demand is also spreading out: the ten most-installed skills took
            30.7% of daily installs in February and between 9.5% and 16.5% every month since
            June.
          </p>
          <p>
            One in five recent installs looks coordinated. Thirty-eight repositories, most
            of them named <Code>superpowers</Code>, republish the same four generic skills
            with near-identical daily install counts. They took 23.2% of trending installs
            in the last 30 days and 39.1% in June. Install counts alone can&apos;t prove
            automation, but any ranking that keeps them overstates demand by a fifth, so we
            removed them from every figure here.
          </p>
          <p>
            Growth is uneven, and it is slowing. Media, video and 3D grew 60 times from
            February to November, business and marketing 26 times and design and frontend 10
            times, while software engineering grew 4.3 times, slower than the market. Across
            all sectors, average daily installs grew 70% from Q1 to Q2 and 72% from Q2 to
            Q3, but only 13% from Q3 to Q4 so far, and six of nine sectors shrank quarter on
            quarter. The November jump in infrastructure and security comes almost entirely
            from Microsoft&apos;s Azure skills.
          </p>
        </SectionText>
        <FigureTable
          caption="Daily installs by sector, February to November 2026"
          className="mt-10"
          columns={[
            { label: "Sector" },
            { label: "Daily installs, Feb", numeric: true },
            { label: "Daily installs, Nov", numeric: true },
            { label: "Feb to Nov", numeric: true },
            { label: "Q3 to Q4 to date", numeric: true },
            { label: "Oct to Nov", numeric: true },
          ]}
          rows={SECTORS.map((row) => [
            row.sector,
            count(row.februaryDaily),
            count(row.novemberDaily),
            multiple(sectorGrowth(row)),
            change(row.quarterChange),
            change(row.monthChange),
          ])}
          total={[
            "All sectors",
            count(ALL_SECTORS.februaryDaily),
            count(ALL_SECTORS.novemberDaily),
            multiple(sectorGrowth(ALL_SECTORS)),
            change(ALL_SECTORS.quarterChange),
            change(ALL_SECTORS.monthChange),
          ]}
        />
        <p className="mt-4 max-w-[36rem] text-[12px] leading-relaxed text-muted">
          skills.sh trending snapshots, 15 February to 23 November 2026, excluding templated
          repositories. February covers 15 to 28 February only, so the February-to-November
          multiples run high for sectors that started small.
        </p>
      </Section>

      <Section tight index="03" id="supply" sources={<References prefix="supply" numbers={[2]} />}>
        <SectionText heading="Supply is aimed at the wrong sectors">
          <p>
            Software engineering holds 30.7% of skills but draws only 14.0% of installs,
            which confirms Vercel&apos;s registry-wide finding
            <Cite prefix="supply" n={2} />. Media, video and 3D is the reverse, with 6.7% of
            supply and 20.8% of demand. Infrastructure and business skills are undersupplied
            too, and their most-installed skills are mostly vendors&apos; skill sets for
            their own platforms, such as Microsoft&apos;s Azure skills, Lark&apos;s
            workplace skills and HeyGen&apos;s video skills.
          </p>
        </SectionText>
        <div className="mt-12">
          <SupplyDemandChart />
        </div>
        <Prose>
          <p>
            Raw skill counts mislead. The 337 catalogue repositories with more than 100
            skills each hold 91.5% of all skill files, and a third of their skills are exact
            copies. The findings below use the 59,096 skills in the other 6,693
            repositories, where owners write and maintain their own work.
          </p>
        </Prose>
      </Section>

      <Section tight index="04" id="updates">
        <SectionText heading="Popular skills change most">
          <p>
            Across the core sample, 36% of skills changed in the last 90 days, and 40% have
            never changed since they were published. Maintenance climbs with visibility,
            reaching 47.5% in repositories with 1,000 or more stars and 64.2% among the top
            skills of 300 leading creators. Only 22.4% of skills declare a version, so most
            installed copies can&apos;t tell which revision they are running.
          </p>
        </SectionText>
        <div className="mt-12">
          <ChangedByStarsChart />
        </div>
        <Prose>
          <p>
            The top of the market moves fastest. We also traced the most-installed skill of
            each of 300 leading individual creators on skills.sh, 288 of which matched a
            single <Code>SKILL.md</Code>{" "}
            and together hold 8.7 million installs. A copy of one of these skills installed
            90 days ago and never updated is now behind for 64% of them, three or more
            revisions behind for 35%, and eleven or more behind for 11%. Skills that changed
            in the last 30 days hold 44% of the group&apos;s installs, and 9 of the 13 skills
            with 100,000 or more installs changed in the last 90 days.
          </p>
        </Prose>
      </Section>

      <Section tight index="05" id="copies" sources={<References prefix="copies" numbers={[3, 4]} />}>
        <SectionText heading="Copies don't keep up">
          <p>
            We matched skills by content hash across repositories. In the core sample, 3,094
            skills began as byte-identical copies of a skill published earlier elsewhere.
            For 1,867 of them the source has changed since, and 71.0% of those copies never
            received any later version; the median copy is two revisions behind. Catalogues
            show the same pattern at scale, where 64.2% of 121,952 copies with a changed
            source never caught up. This puts a direct number on what earlier studies
            observed
            <Cites prefix="copies" numbers={[3, 4]} />: once a skill is copied, its
            source&apos;s improvements stop reaching it.
          </p>
        </SectionText>
      </Section>

      <Section tight index="06" id="owners">
        <SectionText heading="Enterprises maintain more, individuals publish more" />
        <FigureTable
          caption="Enterprise against individual owners"
          className="mt-8 max-w-[42rem]"
          columns={[
            { label: "Measure" },
            { label: "Enterprise", numeric: true },
            { label: "Individual", numeric: true },
          ]}
          rows={OWNER_MEASURES.map((row) => [row.measure, row.enterprise, row.individual])}
        />
        <p className="mt-4 max-w-[36rem] text-[12px] leading-relaxed text-muted">
          Git history as of 23 November 2026; core sample and top-creator sample.
        </p>
        <Prose>
          <p>
            Enterprises version almost twice as often and keep more of their repositories
            active, but the gap between individual skills is small. Popularity, not owner
            type, is what separates well-maintained skills from the rest.
          </p>
        </Prose>
      </Section>

      <Section tight index="07" id="meaning" sources={<References prefix="meaning" numbers={[6]} />}>
        <SectionText heading="What this means">
          <p>
            Creators already ship: the most popular revise their skills every few weeks.
            Distribution is what breaks. Skills install as loose files and update only when
            someone pulls them
            <Cite prefix="meaning" n={6} />, so the gap between what creators ship and what
            agents run is widest on the skills that matter most. Closing it takes
            distribution that versions every revision, lets an installed copy know it is
            behind, and delivers the update to the agent. That is what Varis is building.
          </p>
        </SectionText>
      </Section>

      <Section tight index="08" id="method" sources={<References prefix="method" numbers={[5, 7]} />}>
        <SectionText heading="How we measured it" />
        <ul className="site-body mt-6 max-w-[42rem] list-disc space-y-3 pl-5">
          <Method term="Sample">
            Repositories that appeared on the skills.sh trending list between 15 February
            and 23 November 2026
            <Cite prefix="method" n={7} />, plus repositories with 10 or more stars under 16
            skill-related GitHub topics. We cloned 7,662 on 23 November 2026, and 7,042 held
            at least one <Code>SKILL.md</Code>. GitSkills counts 282,200 repositories with
            skill files
            <Cite prefix="method" n={5} />, so we cover the visible, more popular end of
            supply. A second sample takes the most-installed skill of each of 300 leading
            individual creators from the skills.sh all-time leaderboard on 22 November 2026,
            of which 288 matched a single skill file.
          </Method>
          <Method term="Revisions">
            Each calendar day a skill file changed counts as one revision. Window measures
            count only skills old enough to predate the window, so publishing a skill never
            counts as updating it.
          </Method>
          <Method term="Copies">
            A skill whose first version is byte-identical to a file published earlier in
            another sampled repository. Near-copies are missed, so this undercounts copying.
          </Method>
          <Method term="Enterprise">
            Organisation accounts plus 20 known brand accounts. Community organisations
            count as enterprise.
          </Method>
          <Method term="Demand">
            Daily installs of the roughly 600 skills on the skills.sh trending list, with
            templated repositories removed. Installs are events, not unique users.
          </Method>
          <Method term="Sectors">
            A keyword classifier over each skill&apos;s name, description and path, which
            agrees with our hand labels 68% of the time, so sector shares are indicative.
          </Method>
        </ul>
      </Section>

      <Section tight id="references">
        <SectionText heading="References" />
        <ol className="mt-6 max-w-[42rem] space-y-3 text-[13px] leading-relaxed text-fg/80">
          {REFERENCES.map((source, i) => (
            <li key={source.url} className="flex gap-3">
              <span className="w-4 shrink-0 text-right text-muted tabular-nums">{i + 1}</span>
              <span>
                {source.citation}{" "}
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all text-link hover:underline"
                >
                  {source.url && displayUrl(source.url)}
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              </span>
            </li>
          ))}
        </ol>
        <ButtonRow>
          <SecondaryButton href="/research">All research</SecondaryButton>
        </ButtonRow>
      </Section>
    </main>
  );
}

function Method({ term, children }: { term: string; children: ReactNode }) {
  return (
    <li>
      <span className="text-fg">{term}.</span> {children}
    </li>
  );
}
