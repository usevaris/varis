"use client";

import { SECTORS, sectorGrowth } from "@/lib/research/agent-skills-supply-chain";
import { chartLabel, multiple, percent } from "./chart-format";
import { type BarRow, type BarSeries, GroupedBarChart } from "./grouped-bar-chart";

// Section 02's chart: the paper's sector figures
// (lib/research/agent-skills-supply-chain.ts), less mixed collections,
// which say nothing about a sector.

const ROWS_SHOWN = SECTORS.filter(
  (row) => row.sector !== "Mixed collections and other",
);

const ROWS: BarRow[] = ROWS_SHOWN.map((row) => ({
  label: chartLabel(row.sector),
  values: [row.skillsShare, row.installsShare, sectorGrowth(row)],
}));

/** The two share bars use one scale, 0 to this many percent. */
const SHARE_MAX = 35;

/**
 * The growth bar is relative: each sector's growth as a fraction of the
 * fastest, which runs the full width. It shares the chart's length, not the
 * percent scale, so it's labelled with its multiple ("60.0x"), never a
 * percent.
 */
const GROWTH_MAX = Math.max(...ROWS_SHOWN.map(sectorGrowth));

const SERIES: BarSeries[] = [
  {
    label: "Share of skills",
    colour: "var(--graphite-300)",
    max: SHARE_MAX,
    format: percent,
  },
  {
    label: "Share of installs",
    colour: "var(--graphite-700)",
    max: SHARE_MAX,
    format: percent,
    strong: true,
  },
  {
    label: "Growth in daily installs",
    colour: "var(--brand)",
    max: GROWTH_MAX,
    format: multiple,
    strong: true,
  },
];

/**
 * Share of skills against share of installs by sector, and each sector's
 * growth in daily installs, as three bars per sector. Orange is growth, so
 * the eye goes there; light graphite is supply, and dark graphite is the
 * share of installs.
 */
export function SkillDemandChart() {
  return (
    <GroupedBarChart
      title="State of agent skills (Feb-Nov 2026)"
      rows={ROWS}
      series={SERIES}
      source="Source: Varis, The agent skills supply chain (November 2026). Installs from the skills.sh trending list, excluding templated repositories."
    />
  );
}
