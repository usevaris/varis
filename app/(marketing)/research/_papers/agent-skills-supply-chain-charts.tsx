"use client";

import {
  CHANGED_BY_STARS,
  SECTORS,
} from "@/lib/research/agent-skills-supply-chain";
import { chartLabel, percent } from "../../_components/visuals/chart-format";
import { GroupedBarChart } from "../../_components/visuals/grouped-bar-chart";

// The charts in "The agent skills supply chain". On the client, because a
// chart's series carry their value formatters, and functions don't cross
// from a server component.

/** Most-supplied first, so the gap under software engineering leads. */
const BY_SUPPLY = [...SECTORS].sort((a, b) => b.skillsShare - a.skillsShare);

/** Share of skills against share of installs, per sector. */
export function SupplyDemandChart() {
  return (
    <GroupedBarChart
      title="Software engineering supplies 31% of skills but draws 14% of installs"
      right="to-line"
      rows={BY_SUPPLY.map((row) => ({
        label: chartLabel(row.sector),
        values: [row.skillsShare, row.installsShare],
      }))}
      series={[
        {
          label: "Share of skills published (core sample)",
          colour: "var(--graphite-300)",
          max: 35,
          format: percent,
        },
        {
          label: "Share of trending installs, last 30 days",
          colour: "var(--graphite-700)",
          max: 35,
          format: percent,
          strong: true,
        },
      ]}
      source="59,096 skills in 6,693 repositories; installs from skills.sh trending snapshots, 25 October to 23 November 2026."
    />
  );
}

/**
 * The share of skills changed in the last 90 days, by repository stars,
 * with the top-creator sample in orange.
 */
export function ChangedByStarsChart() {
  return (
    <GroupedBarChart
      title="Popular skills are far more likely to have changed in the last 90 days"
      rows={CHANGED_BY_STARS.map((row) => ({
        label: `${row.group} (${row.skills.toLocaleString("en-GB")} skills)`,
        values: [row.changedShare],
        accent: row.topCreators,
      }))}
      series={[
        {
          label: "Changed in the last 90 days",
          colour: "var(--graphite-700)",
          max: 70,
          format: percent,
          strong: true,
        },
      ]}
      source="Share of skills at least 90 days old with a revision after 25 August 2026, by repository stars. Top 300: the most-installed skill of each of 300 leading individual creators on skills.sh. Git history as of 23 November 2026."
    />
  );
}
