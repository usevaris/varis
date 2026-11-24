// The figures behind "The agent skills supply chain" (November 2026), as the
// paper prints them. The paper's page draws its tables and charts from
// here, and so does the homepage's section 02 chart, so a correction lands
// in both.

export type SectorFigures = {
  sector: string;
  /** Share of skills published, core sample, in percent. */
  skillsShare: number;
  /** Share of trending installs, 25 October to 23 November, in percent. */
  installsShare: number;
  /** Average daily installs, 15 to 28 February. */
  februaryDaily: number;
  /** Average daily installs, November to the 23rd. */
  novemberDaily: number;
  /** Change in average daily installs, Q3 to Q4 so far, in percent. */
  quarterChange: number;
  /** Change in average daily installs, October to November, in percent. */
  monthChange: number;
};

/** Every sector, fastest growth first, as in the paper's growth table. */
export const SECTORS: SectorFigures[] = [
  {
    sector: "Media, video and 3D",
    skillsShare: 6.7,
    installsShare: 20.8,
    februaryDaily: 4_205,
    novemberDaily: 252_258,
    quarterChange: 62,
    monthChange: -19,
  },
  {
    sector: "Business and marketing",
    skillsShare: 9.4,
    installsShare: 16.3,
    februaryDaily: 7_100,
    novemberDaily: 186_664,
    quarterChange: -10,
    monthChange: 7,
  },
  {
    sector: "Design and frontend",
    skillsShare: 8.7,
    installsShare: 12.7,
    februaryDaily: 14_563,
    novemberDaily: 148_328,
    quarterChange: 36,
    monthChange: -15,
  },
  {
    sector: "Research, data and finance",
    skillsShare: 7.4,
    installsShare: 1.9,
    februaryDaily: 1_962,
    novemberDaily: 17_603,
    quarterChange: -47,
    monthChange: -24,
  },
  {
    sector: "Writing and documents",
    skillsShare: 8.1,
    installsShare: 3.7,
    februaryDaily: 7_318,
    novemberDaily: 43_007,
    quarterChange: -8,
    monthChange: -15,
  },
  {
    sector: "Agent workflows",
    skillsShare: 14.5,
    installsShare: 12.7,
    februaryDaily: 28_925,
    novemberDaily: 150_026,
    quarterChange: -7,
    monthChange: -8,
  },
  {
    sector: "Software engineering",
    skillsShare: 30.7,
    installsShare: 14.0,
    februaryDaily: 38_748,
    novemberDaily: 167_516,
    quarterChange: -4,
    monthChange: -14,
  },
  {
    sector: "Mixed collections and other",
    skillsShare: 8.5,
    installsShare: 2.2,
    februaryDaily: 9_477,
    novemberDaily: 29_090,
    quarterChange: -24,
    monthChange: -42,
  },
  {
    sector: "Infrastructure and security",
    skillsShare: 6.0,
    installsShare: 15.7,
    februaryDaily: 88_213,
    novemberDaily: 227_917,
    quarterChange: 88,
    monthChange: 308,
  },
];

/** The growth table's last row. */
export const ALL_SECTORS = {
  februaryDaily: 200_511,
  novemberDaily: 1_222_408,
  quarterChange: 13,
  monthChange: 2,
};

/** Growth in daily installs, February to November, as a multiple. */
export function sectorGrowth(
  figures: Pick<SectorFigures, "februaryDaily" | "novemberDaily">,
): number {
  return figures.novemberDaily / figures.februaryDaily;
}

/** The summary table at the top of the paper. */
export const KEY_FINDINGS: { finding: string; result: string }[] = [
  { finding: "Growth in daily installs, February to November 2026", result: "6.1x" },
  { finding: "Share of recent installs from templated repositories", result: "23%" },
  {
    finding: "Software engineering share of skills against share of installs",
    result: "31% against 14%",
  },
  {
    finding: "Skills changed in the last 90 days: all, 1,000+ stars, top creators",
    result: "36%, 48%, 64%",
  },
  { finding: "Skills that declare a version", result: "22%" },
  { finding: "Copies that never received their source's update", result: "71%" },
];

/**
 * Share of skills at least 90 days old with a revision after 25 August
 * 2026, by repository stars, and for the top-creator sample.
 */
export const CHANGED_BY_STARS: {
  group: string;
  skills: number;
  changedShare: number;
  /** The top-creator sample, set apart from the star bands. */
  topCreators?: boolean;
}[] = [
  { group: "10 to 49 stars", skills: 19_968, changedShare: 30.1 },
  { group: "50 to 199 stars", skills: 9_116, changedShare: 40.0 },
  { group: "200 to 999 stars", skills: 5_459, changedShare: 38.6 },
  { group: "1,000+ stars", skills: 5_401, changedShare: 47.5 },
  { group: "Top 300", skills: 257, changedShare: 64.2, topCreators: true },
];

/** Enterprise against individual owners. */
export const OWNER_MEASURES: {
  measure: string;
  enterprise: string;
  individual: string;
}[] = [
  { measure: "Repositories with skills", enterprise: "1,621", individual: "5,421" },
  { measure: "Share of recent installs", enterprise: "60.5%", individual: "27.9%" },
  {
    measure: "Repositories that changed a skill in the last 90 days",
    enterprise: "55.9%",
    individual: "40.9%",
  },
  { measure: "Skills changed in the last 90 days", enterprise: "38.5%", individual: "34.7%" },
  { measure: "Skills that declare a version", enterprise: "31.5%", individual: "18.1%" },
  {
    measure: "Copies that never received an update",
    enterprise: "59.4%",
    individual: "74.5%",
  },
];
