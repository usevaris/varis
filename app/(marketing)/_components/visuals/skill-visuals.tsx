import type { CSSProperties } from "react";
import { Reveal } from "../reveal";
import { Panel } from "./panel";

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
