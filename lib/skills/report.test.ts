import { describe, expect, it } from "vitest";
import { type SkillReport, UNCATEGORISED_NOTICE } from "./pipeline";
import { reportEmailParagraphs, skillOutcomeText, summariseReport } from "./report";

function skill(name: string, outcome: SkillReport["outcome"], notices: string[] = []): SkillReport {
  return { name, folder: name, outcome, notices };
}

const PUBLISHED: SkillReport["outcome"] = {
  kind: "published", versionNumber: 2, created: false, replaces: null, status: "approved", reasons: [],
};

describe("skillOutcomeText", () => {
  it("says what happened, and what a rename means for installs", () => {
    expect(skillOutcomeText(skill("a", PUBLISHED))).toBe("Published version 2.");
    expect(skillOutcomeText(skill("a", { ...PUBLISHED, replaces: "old" }))).toContain(
      "agents that have `old` move to it free",
    );
    expect(skillOutcomeText(skill("a", { kind: "linked_elsewhere", repository: "ada/old" }))).toContain(
      "Only that repository updates it",
    );
  });
});

describe("summariseReport", () => {
  it("succeeds when every skill published", () => {
    const s = summariseReport({ skills: [skill("a", PUBLISHED)], deprecated: [], warnings: [] });
    expect(s).toMatchObject({ conclusion: "success", title: "Published 1 skill" });
    expect(s.summary).toContain("### `a`");
  });

  it("fails when any skill didn't publish, counting them", () => {
    const s = summariseReport({
      skills: [skill("a", PUBLISHED), skill("b", { kind: "failed", problems: ["Bad."] })],
      deprecated: [],
      warnings: ["`x/skill.md` isn't read."],
    });
    expect(s).toMatchObject({ conclusion: "failure", title: "1 of 2 skills not published" });
    expect(s.summary).toContain("### Warnings");
  });

  it("is neutral when nothing changed, or no skills exist", () => {
    expect(summariseReport({ skills: [skill("a", { kind: "unchanged" })], deprecated: [], warnings: [] }))
      .toMatchObject({ conclusion: "neutral", title: "No skill changed" });
    expect(summariseReport({ skills: [], deprecated: [], warnings: [] }))
      .toMatchObject({ conclusion: "neutral", title: "No skills found" });
  });

  it("succeeds for a push that only deprecates, and lists them", () => {
    const s = summariseReport({ skills: [], deprecated: ["old"], warnings: [] });
    expect(s).toMatchObject({ conclusion: "success", title: "Deprecated 1 skill" });
    expect(s.summary).toContain("`old` left the repository");
  });

  it("treats a held version as not published", () => {
    const s = summariseReport({ skills: [skill("a", { ...PUBLISHED, status: "held" })], deprecated: [], warnings: [] });
    expect(s.conclusion).toBe("failure");
  });
});

describe("reportEmailParagraphs", () => {
  it("names each problem and each skill listed with no category", () => {
    expect(reportEmailParagraphs({
      skills: [
        skill("a", PUBLISHED),
        skill("b", { kind: "failed", problems: ["Bad."] }),
        skill("c", PUBLISHED, [UNCATEGORISED_NOTICE]),
      ],
      deprecated: [],
      warnings: [],
    })).toEqual([`b: Not published. Bad.`, `c: ${UNCATEGORISED_NOTICE}`]);
  });

  it("needs no email when everything published with a category", () => {
    expect(reportEmailParagraphs({ skills: [skill("a", PUBLISHED)], deprecated: [], warnings: [] })).toBeNull();
  });
});
