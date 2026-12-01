import { describe, expect, it } from "vitest";
import { discoverSkills, type SourceFile } from "./discover";

function file(path: string): SourceFile {
  return { path, blobSha: "a".repeat(40), size: 10, mode: "100644" };
}

describe("discoverSkills", () => {
  it("finds each folder that directly holds SKILL.md, with paths relative to it", () => {
    const found = discoverSkills(
      [file("skills/notes/SKILL.md"), file("skills/notes/scripts/run.sh"), file("README.md"),
        file("skills/pdf/SKILL.md")],
      "repo",
    );
    expect(found.skills.map((s) => [s.folder, s.name])).toEqual([
      ["skills/notes", "notes"],
      ["skills/pdf", "pdf"],
    ]);
    expect(found.skills[0].files.map((f) => f.path)).toEqual(["SKILL.md", "scripts/run.sh"]);
    expect(found.failed).toEqual([]);
  });

  it("names a skill at the top after the repository or uploaded folder", () => {
    const found = discoverSkills([file("SKILL.md"), file("guide.md")], "release-notes");
    expect(found.skills).toHaveLength(1);
    expect(found.skills[0]).toMatchObject({ folder: "", name: "release-notes" });
    expect(found.skills[0].files.map((f) => f.path)).toEqual(["SKILL.md", "guide.md"]);
  });

  it("fails a skill holding another, and the nested one, while others still publish", () => {
    const found = discoverSkills(
      [file("a/SKILL.md"), file("a/b/SKILL.md"), file("c/SKILL.md")],
      "repo",
    );
    expect(found.skills.map((s) => s.name)).toEqual(["c"]);
    expect(found.failed.map((s) => s.name)).toEqual(["a", "b"]);
    expect(found.failed[0].problem).toContain("Another `SKILL.md`");
  });

  it("fails every skill under a top-level SKILL.md", () => {
    const found = discoverSkills([file("SKILL.md"), file("x/SKILL.md")], "repo");
    expect(found.skills).toEqual([]);
    expect(found.failed.map((s) => s.name)).toEqual(["repo", "x"]);
  });

  it("never reads a case variant, and warns about it", () => {
    const found = discoverSkills([file("notes/skill.md"), file("other/Skill.MD")], "repo");
    expect(found.skills).toEqual([]);
    expect(found.warnings).toHaveLength(2);
    expect(found.warnings[0]).toContain("`notes/skill.md` isn't read");
  });

  it("ignores folders without a SKILL.md", () => {
    expect(discoverSkills([file("docs/readme.md")], "repo").skills).toEqual([]);
  });
});
