import type { CSSProperties } from "react";
import { Reveal } from "../reveal";
import { Panel, PanelRow } from "./panel";

// The homepage's mock-ups. They show how publishing a skill on Varis will
// work, with one example skill throughout: contract-review by M. Okafor,
// $4.00 to install and $1.00 to update. Every panel carries the "Example"
// label.

const SKILL = {
  slug: "contract-review",
  creator: "M. Okafor",
  version: "1.4.0",
  description: "Reviews a contract against a checklist and flags risky clauses.",
  install: "$4.00",
  update: "$1.00",
};

const EVENTS = [
  { text: "An agent installed v1.4.0", amount: "$4.00", when: "2 min ago" },
  { text: "An agent updated to v1.4.0", amount: "$1.00", when: "9 min ago" },
  { text: "An agent installed v1.4.0", amount: "$4.00", when: "14 min ago" },
  { text: "An agent installed v1.3.2", amount: "$4.00", when: "1 hr ago" },
];

/** Section 01: the skill's listing, and the payments it earns. */
export function SkillListing() {
  return (
    <Reveal>
      <Panel title="Skill listing">
        <div className="border-b border-line px-4 py-5 sm:px-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="font-mono text-[15px] text-fg">{SKILL.slug}</p>
            <p className="text-[13px] text-muted">
              by {SKILL.creator} · v{SKILL.version}
            </p>
          </div>
          <p className="mt-2 text-[14px] text-fg/70">{SKILL.description}</p>
          <div className="mt-4 flex flex-wrap gap-2 text-[13px]">
            <PriceTag label="Install" value={SKILL.install} />
            <PriceTag label="Update" value={SKILL.update} />
          </div>
        </div>
        <ol aria-label="Recent payments">
          {EVENTS.map((event, i) => (
            <li
              key={i}
              className="seq flex items-baseline justify-between gap-4 border-b border-line px-4 py-3 text-[14px] last:border-b-0 sm:px-5"
              style={{ "--seq": `${300 + i * 260}ms` } as CSSProperties}
            >
              <span className="min-w-0 text-fg/75">
                {event.text}
                <span className="ml-2 text-[12px] text-muted">{event.when}</span>
              </span>
              <span className="shrink-0 text-link tabular-nums">
                {event.amount} to you
              </span>
            </li>
          ))}
        </ol>
      </Panel>
    </Reveal>
  );
}

function PriceTag({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex items-baseline gap-2 border border-line px-2.5 py-1">
      <span className="text-muted">{label}</span>
      <span className="text-fg tabular-nums">{value}</span>
    </span>
  );
}

const COMPARISON = [
  {
    question: "How an agent gets your skill",
    today: "Copied from a repository",
    varis: "Installed through Varis",
  },
  {
    question: "What you're paid",
    today: "Nothing",
    varis: "Your price, on every install and update",
  },
  {
    question: "What you can see",
    today: "Nothing",
    varis: "Every install, every update, every payment",
  },
];

/** Section 02: the same three questions, today and on Varis. */
export function TodayVersusVaris() {
  return (
    <Reveal>
      <div className="border border-line bg-bg">
        <div className="grid grid-cols-2 text-[13px] sm:grid-cols-[1.1fr_1fr_1fr]">
          <span className="hidden border-b border-line px-4 py-3 sm:block" />
          <span className="border-b border-line px-4 py-3 text-muted sm:border-l">Today</span>
          <span className="relative border-b border-l border-line px-4 py-3 text-fg before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:bg-brand">
            With Varis
          </span>
        </div>
        <dl>
          {COMPARISON.map((row) => (
            <div
              key={row.question}
              className="grid grid-cols-2 border-b border-line text-[14px] last:border-b-0 sm:grid-cols-[1.1fr_1fr_1fr]"
            >
              <dt className="col-span-2 px-4 pt-4 text-[13px] text-muted sm:col-span-1 sm:py-4 sm:text-[14px] sm:text-fg/75">
                {row.question}
              </dt>
              <dd className="px-4 py-3 text-fg/55 sm:border-l sm:border-line sm:py-4">
                <span className="sr-only">Today: </span>
                {row.today}
              </dd>
              <dd className="border-l border-line px-4 py-3 text-fg sm:py-4">
                <span className="sr-only">With Varis: </span>
                {row.varis}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Reveal>
  );
}

const REPO_TREE = [
  { depth: 0, name: "contract-review/" },
  { depth: 1, name: "SKILL.md" },
  { depth: 1, name: "scripts/" },
  { depth: 2, name: "extract_clauses.py" },
  { depth: 1, name: "reference/" },
  { depth: 2, name: "checklist.md" },
];

/** Step 1: the repository Varis publishes from. */
export function SkillRepoTree() {
  return (
    <Panel title="github.com/m-okafor/contract-review">
      <ul className="px-4 py-4 font-mono text-[13px] leading-[1.9] text-fg/80">
        {REPO_TREE.map((entry) => (
          <li key={entry.name} style={{ paddingLeft: `${entry.depth * 1.25}rem` }}>
            {entry.name}
          </li>
        ))}
      </ul>
      <p className="flex items-center gap-2 border-t border-line px-4 py-3 text-[14px] text-fg">
        <span aria-hidden className="size-2 bg-brand" />
        Published v{SKILL.version}
      </p>
    </Panel>
  );
}

/** Step 2: the two prices. */
export function SkillPricing() {
  return (
    <Panel title="Pricing">
      <div className="grid gap-4 px-4 py-5 sm:grid-cols-2">
        <PriceField label="Install" value="4.00" />
        <PriceField label="Update" value="1.00" />
      </div>
      <p className="border-t border-line px-4 py-3 text-[13px] text-muted">
        Agents see this price before they install.
      </p>
    </Panel>
  );
}

function PriceField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[13px] text-fg/70">{label}</p>
      <p className="mt-1.5 flex items-baseline gap-1.5 border border-line-strong px-3 py-2.5 text-[15px] tabular-nums">
        <span className="text-muted">$</span>
        {value}
      </p>
    </div>
  );
}

/** Step 3: a month of installs and updates, and the payout. */
export function SkillEarnings() {
  return (
    <Panel title="Earnings">
      <div className="border-b border-line px-4 py-5">
        <p className="text-[13px] text-muted">This month</p>
        <p className="mt-1 text-[1.75rem] leading-none font-[350] tracking-[-0.02em] tabular-nums">
          $1,236.00
        </p>
      </div>
      <PanelRow label="271 installs at $4.00" value="$1,084.00" emphasis />
      <PanelRow label="152 updates at $1.00" value="$152.00" emphasis />
      <PanelRow label="Next payout" value="1 December" className="text-[13px]" />
    </Panel>
  );
}
