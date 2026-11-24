import { describe, expect, it } from "vitest";
import { findResearchPaper, RESEARCH_PAPERS, researchPaperPath } from "./papers";

describe("research papers", () => {
  it("gives every paper a unique, URL-safe slug", () => {
    const slugs = RESEARCH_PAPERS.map((paper) => paper.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("finds a paper by its slug, and nothing for an unknown one", () => {
    const [first] = RESEARCH_PAPERS;
    expect(findResearchPaper(first.slug)).toBe(first);
    expect(findResearchPaper("no-such-paper")).toBeUndefined();
  });

  it("builds the paper's path under /research", () => {
    expect(researchPaperPath({ slug: "agent-skills-supply-chain" })).toBe(
      "/research/agent-skills-supply-chain",
    );
  });
});
