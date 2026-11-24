import { describe, expect, it } from "vitest";
import {
  ALL_SECTORS,
  CHANGED_BY_STARS,
  SECTORS,
  sectorGrowth,
} from "./agent-skills-supply-chain";

// The paper's figures restate each other in several places. These checks
// catch a typo in one copy that the others would contradict.
describe("the agent skills supply chain figures", () => {
  it("has shares of skills and of installs that each sum to 100%", () => {
    const sum = (pick: (row: (typeof SECTORS)[number]) => number) =>
      SECTORS.reduce((total, row) => total + pick(row), 0);
    expect(sum((row) => row.skillsShare)).toBeCloseTo(100, 1);
    expect(sum((row) => row.installsShare)).toBeCloseTo(100, 1);
  });

  it("matches each sector's printed growth multiple", () => {
    const printed: Record<string, number> = {
      "Media, video and 3D": 60.0,
      "Business and marketing": 26.3,
      "Design and frontend": 10.2,
      "Research, data and finance": 9.0,
      "Writing and documents": 5.9,
      "Agent workflows": 5.2,
      "Software engineering": 4.3,
      "Mixed collections and other": 3.1,
      "Infrastructure and security": 2.6,
    };
    for (const row of SECTORS) {
      expect(Number(sectorGrowth(row).toFixed(1))).toBe(printed[row.sector]);
    }
    expect(Number(sectorGrowth(ALL_SECTORS).toFixed(1))).toBe(6.1);
  });

  // Each sector's average is rounded on its own, so the sum can miss the
  // total by up to one install per sector (November's misses by one).
  it("sums the sectors' daily installs to the all-sectors row", () => {
    const february = SECTORS.reduce((total, row) => total + row.februaryDaily, 0);
    const november = SECTORS.reduce((total, row) => total + row.novemberDaily, 0);
    expect(Math.abs(february - ALL_SECTORS.februaryDaily)).toBeLessThanOrEqual(SECTORS.length);
    expect(Math.abs(november - ALL_SECTORS.novemberDaily)).toBeLessThanOrEqual(SECTORS.length);
  });

  it("orders the sectors fastest growth first", () => {
    const growth = SECTORS.map(sectorGrowth);
    expect([...growth].sort((a, b) => b - a)).toEqual(growth);
  });

  it("sets apart exactly one top-creator group, last", () => {
    expect(CHANGED_BY_STARS.filter((row) => row.topCreators)).toHaveLength(1);
    expect(CHANGED_BY_STARS.at(-1)?.topCreators).toBe(true);
  });
});
