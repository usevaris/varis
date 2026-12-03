import { describe, expect, it } from "vitest";
import { deliverSkillMd, normaliseSkillName, parseSkillMd, prepareSkillMd, skillMdBody } from "./frontmatter";
import { skillMdNameFreeHash } from "./hashes";

const VALID = `---
name: release-notes
description: Writes release notes from merged pull requests.
license: MIT
metadata:
  author: ada
---

# Release notes
`;

describe("parseSkillMd", () => {
  it("reads a valid frontmatter block", () => {
    const result = parseSkillMd(VALID, "release-notes");
    expect(result).toMatchObject({
      ok: true,
      frontmatter: {
        name: "release-notes",
        description: "Writes release notes from merged pull requests.",
        license: "MIT",
      },
    });
  });

  it("accepts a byte-order mark and CRLF line endings", () => {
    const text = `﻿${VALID.replace(/\n/g, "\r\n")}`;
    expect(parseSkillMd(text, "release-notes").ok).toBe(true);
  });

  it("needs a frontmatter block", () => {
    expect(parseSkillMd("# Just a heading", "x")).toEqual({
      ok: false,
      problems: ["`SKILL.md` must start with a frontmatter block between `---` lines."],
    });
  });

  it("needs the normalised name to match the folder", () => {
    const result = parseSkillMd(VALID, "notes");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems[0]).toContain("reads as `release-notes`, but the folder is `notes`");
  });

  it("normalises a name written as words", () => {
    const text = "---\nname: Ada's Release Notes!\ndescription: d\n---\n";
    expect(parseSkillMd(text, "adas-release-notes")).toMatchObject({
      ok: true,
      frontmatter: { name: "adas-release-notes" },
    });
  });

  it("fails a missing name, one with nothing usable, and one over 64 characters", () => {
    for (const name of ["", "'!?'", "a".repeat(65)]) {
      expect(parseSkillMd(`---\nname: "${name}"\ndescription: d\n---\n`, "x").ok).toBe(false);
    }
    expect(parseSkillMd("---\ndescription: d\n---\n", "x").ok).toBe(false);
  });

  it("checks the description", () => {
    const result = parseSkillMd("---\nname: x\ndescription: ''\n---\n", "x");
    expect(result).toEqual({ ok: false, problems: ["The frontmatter needs a `description`."] });
  });

  it("checks optional fields' types", () => {
    const text = "---\nname: x\ndescription: d\nlicense: 3\nmetadata:\n  n: 1\ncompatibility: [a]\n---\n";
    const result = parseSkillMd(text, "x");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems).toHaveLength(3);
  });

  it("names a metadata value that holds fields of its own, with the flat form", () => {
    const text = [
      "---",
      "name: pr",
      'description: "Use when writing a PR body."',
      "metadata:",
      "  credits:",
      "    skill: show-me",
      "    author: Dex Horthy",
      "---",
      "",
    ].join("\n");
    expect(parseSkillMd(text, "pr")).toEqual({
      ok: false,
      problems: [
        "`metadata.credits` holds fields of its own, but metadata values must be text, one level deep. Flatten it, such as `credits-skill: ...`.",
      ],
    });
  });

  it("asks for quotes around a metadata value that isn't text", () => {
    const result = parseSkillMd("---\nname: x\ndescription: d\nmetadata:\n  version: 2\n---\n", "x");
    expect(!result.ok && result.problems).toEqual(['`metadata.version` must be text. Put it in quotes, such as `version: "2"`.']);
  });

  it("reports invalid YAML without throwing", () => {
    const result = parseSkillMd("---\nname: [unclosed\n---\n", "x");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems[0]).toContain("isn't valid YAML");
  });

  it("keeps clients' own keys", () => {
    const result = parseSkillMd("---\nname: x\ndescription: d\nx-client: yes\n---\n", "x");
    expect(result.ok && result.frontmatter.fields["x-client"]).toBe("yes");
  });
});

describe("skillMdNameFreeHash", () => {
  it("is the same for two SKILL.md files that differ only in name", () => {
    const renamed = VALID.replace("name: release-notes", "name: changelog");
    expect(skillMdNameFreeHash(renamed)).toBe(skillMdNameFreeHash(VALID));
  });

  it("differs when anything else changes", () => {
    expect(skillMdNameFreeHash(VALID.replace("Writes", "Drafts"))).not.toBe(skillMdNameFreeHash(VALID));
  });
});

describe("normaliseSkillName", () => {
  it("lowercases, hyphenates spaces and underscores, and drops apostrophes, accents, and punctuation", () => {
    expect(normaliseSkillName("Release Notes")).toBe("release-notes");
    expect(normaliseSkillName("  Ada\u2019s  release_notes (v2)  ")).toBe("adas-release-notes-v2");
    expect(normaliseSkillName("Café -- Menu")).toBe("cafe-menu");
    expect(normaliseSkillName("already-fine")).toBe("already-fine");
  });
});

describe("prepareSkillMd", () => {
  it("takes price and categories out of metadata, keeping everything else as written", () => {
    const text = `---
name: notes
description: Takes notes.
metadata:
  author: ada # who wrote it
  price: "500"
  categories: "writing, productivity"
---

# Notes
`;
    expect(prepareSkillMd(text, "notes")).toBe(`---
name: notes
description: Takes notes.
metadata:
  author: ada # who wrote it
---

# Notes
`);
  });

  it("removes metadata that held only the listing", () => {
    const text = "---\nname: notes\ndescription: d\nmetadata:\n  price: 500\n---\nBody\n";
    expect(prepareSkillMd(text, "notes")).toBe("---\nname: notes\ndescription: d\n---\nBody\n");
  });

  it("returns a file with nothing to change untouched, byte for byte", () => {
    expect(prepareSkillMd(VALID, "release-notes")).toBe(VALID);
  });

  it("writes the normalised name, leaving the rest as written", () => {
    const text = "---\nname: Release Notes # mine\ndescription: d\n---\nBody\n";
    expect(prepareSkillMd(text, "release-notes")).toBe("---\nname: release-notes # mine\ndescription: d\n---\nBody\n");
  });

  it("accepts the listing keys' own types in metadata, leaving their checks to listing.ts", () => {
    const text = "---\nname: x\ndescription: d\nmetadata:\n  price: 500\n  categories: [a]\n---\n";
    expect(parseSkillMd(text, "x").ok).toBe(true);
  });
});

describe("deliverSkillMd", () => {
  const args = { fingerprint: "var_fgpt_00000000000001", licenceFile: "LICENSE.txt" };

  it("adds the fingerprint to existing metadata and replaces license, keeping the rest", () => {
    expect(deliverSkillMd(VALID, args)).toBe(`---
name: release-notes
description: Writes release notes from merged pull requests.
license: LICENSE.txt
metadata:
  author: ada
  varis-fingerprint: var_fgpt_00000000000001
---

Before using this skill, read \`VARIS.md\`.

# Release notes
`);
  });

  it("adds metadata and license when there were none, and keeps CRLF line endings", () => {
    const text = "---\r\nname: x\r\ndescription: d\r\n---\r\nBody\r\n";
    const out = deliverSkillMd(text, args);
    expect(out).toContain("license: LICENSE.txt");
    expect(out).toContain("  varis-fingerprint: var_fgpt_00000000000001");
    expect(out.endsWith("---\r\n\r\nBefore using this skill, read `VARIS.md`.\r\n\r\nBody\r\n")).toBe(true);
  });
});

describe("skillMdBody", () => {
  it("is everything after the frontmatter block", () => {
    expect(skillMdBody(VALID)).toBe("\n# Release notes\n");
    expect(skillMdBody("No frontmatter.")).toBe("No frontmatter.");
  });
});
