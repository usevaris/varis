import { describe, expect, it } from "vitest";
import { changeBasisPoints, classifyUpdateTier, SUCCESSOR_SIMILARITY, similarity } from "./updates";

describe("similarity", () => {
  it("weights shared content by bytes, whatever the paths", () => {
    const old = [{ hash: "s", size: 100 }, { hash: "x", size: 300 }];
    const renamed = [{ hash: "s", size: 100 }, { hash: "x", size: 300 }];
    expect(similarity(renamed, old)).toBe(1);
  });

  it("divides by the larger skill", () => {
    const old = [{ hash: "s", size: 100 }, { hash: "x", size: 300 }];
    const smaller = [{ hash: "x", size: 300 }];
    expect(similarity(smaller, old)).toBe(0.75);
    expect(similarity(old, smaller)).toBe(0.75);
  });

  it("counts a repeated file once per match", () => {
    expect(similarity([{ hash: "x", size: 10 }, { hash: "x", size: 10 }], [{ hash: "x", size: 10 }]))
      .toBe(0.5);
  });

  it("calls 70% a successor", () => {
    expect(SUCCESSOR_SIMILARITY).toBe(0.7);
    expect(similarity([], [])).toBe(0);
  });
});

describe("changeBasisPoints", () => {
  it("is bytes added plus removed over the previous bytes, rounded down", () => {
    expect(changeBasisPoints({ added: 10, removed: 5 }, 1000)).toBe(150);
    expect(changeBasisPoints({ added: 1, removed: 0 }, 3)).toBe(3333);
    expect(changeBasisPoints({ added: 1000, removed: 1000 }, 1000)).toBe(20_000);
  });
});

describe("classifyUpdateTier", () => {
  const MD = (body: string) => `---\nname: notes\ndescription: d\n---\n${body}`;
  const BODY = "# Notes\n\nTake notes.\n\n## Usage\n\nRun it.\n";
  const LONG = "Explains it in detail. ".repeat(10);
  const SKILL = { path: "SKILL.md", blobSha: "a", size: 100 };
  const base = {
    before: [SKILL],
    after: [{ ...SKILL, blobSha: "b" }],
    beforeSkillMd: MD(BODY),
    afterSkillMd: MD(BODY),
    change: 100,
    changeSinceQualifying: 0,
  };

  it("calls a small edit free", () => {
    expect(classifyUpdateTier(base)).toBe("free");
  });

  it("calls 70% or more an overhaul", () => {
    // Short of 70%, a change past 30% still qualifies on the running total.
    expect(classifyUpdateTier({ ...base, change: 6999 })).toBe("qualifying");
    expect(classifyUpdateTier({ ...base, change: 7000 })).toBe("overhaul");
    expect(classifyUpdateTier({ ...base, change: 15_000 })).toBe("overhaul");
  });

  it("qualifies a new script of 200 bytes or more", () => {
    const script = (path: string, size: number, blobSha = "s") => ({ path, blobSha, size });
    const withScript = (f: ReturnType<typeof script>) => ({ ...base, after: [...base.after, f] });
    expect(classifyUpdateTier(withScript(script("scripts/run.py", 200)))).toBe("qualifying");
    expect(classifyUpdateTier(withScript(script("scripts/Run.TS", 500)))).toBe("qualifying");
    expect(classifyUpdateTier(withScript(script("scripts/run.py", 199)))).toBe("free");
    expect(classifyUpdateTier(withScript(script("notes/guide.md", 900)))).toBe("free");
  });

  it("doesn't count a script that moved, by its blob SHA", () => {
    const moved = { ...base, before: [SKILL, { path: "run.sh", blobSha: "s", size: 400 }] };
    expect(classifyUpdateTier({ ...moved, after: [...base.after, { path: "scripts/run.sh", blobSha: "s", size: 400 }] }))
      .toBe("free");
  });

  it("doesn't count an edited script at the same path", () => {
    const before = [SKILL, { path: "run.sh", blobSha: "s", size: 400 }];
    expect(classifyUpdateTier({ ...base, before, after: [...base.after, { path: "run.sh", blobSha: "t", size: 900 }] }))
      .toBe("free");
  });

  it("qualifies a new heading at the highest level with 200 bytes under it", () => {
    expect(classifyUpdateTier({ ...base, afterSkillMd: MD(`${BODY}\n# Examples\n\n${LONG}\n`) })).toBe("qualifying");
  });

  it("doesn't count a short section, a lower level, a renamed case, or a code block", () => {
    const after = (extra: string) => classifyUpdateTier({ ...base, afterSkillMd: MD(`${BODY}${extra}`) });
    expect(after("\n# Examples\n\nShort.\n")).toBe("free");
    expect(after(`\n## Examples\n\n${LONG}\n`)).toBe("free");
    expect(after("\n```\n# Not a heading\n" + LONG + "\n```\n")).toBe("free");
    expect(classifyUpdateTier({ ...base, afterSkillMd: MD(BODY.replace("# Notes", "#   NOTES  ") + LONG) }))
      .toBe("free");
  });

  it("takes the highest level from the previous body", () => {
    const before = MD("## Usage\n\nRun it.\n");
    expect(classifyUpdateTier({ ...base, beforeSkillMd: before, afterSkillMd: `${before}\n## Setup\n\n${LONG}\n` }))
      .toBe("qualifying");
  });

  it("qualifies the update that takes the running total past 30%", () => {
    expect(classifyUpdateTier({ ...base, changeSinceQualifying: 2900, change: 100 })).toBe("free");
    expect(classifyUpdateTier({ ...base, changeSinceQualifying: 2900, change: 101 })).toBe("qualifying");
  });
});
