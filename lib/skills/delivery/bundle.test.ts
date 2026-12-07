import { describe, expect, it } from "vitest";
import { type BundleInput, buildBundle } from "./bundle";

const SKILL_MD = "---\nname: notes\ndescription: Takes notes.\nlicense: MIT\n---\n\n# Notes\n";
const STORED: Record<string, string> = {
  "SKILL.md": SKILL_MD,
  "scripts/run.sh": "#!/bin/sh\n",
  "LICENSE": "Ada's own terms.\n",
};

function input(overrides: Partial<BundleInput["version"]> = {}): BundleInput {
  return {
    skill: { id: "var_skll_00000000000001", name: "notes", description: "Takes notes.", ownerName: "Ada", ownerSlug: "ada" },
    version: {
      number: 3,
      files: [{ path: "SKILL.md", executable: false }, { path: "scripts/run.sh", executable: true }],
      licence: { spdxId: "MIT", file: null },
      firstVersionYear: 2026,
      ...overrides,
    },
    fingerprint: "var_fgpt_00000000000001",
    read: async (path) => new TextEncoder().encode(STORED[path]),
  };
}

const asText = async (i: BundleInput) =>
  Object.fromEntries((await buildBundle(i)).map((f) => [f.path, new TextDecoder().decode(f.bytes)]));

describe("buildBundle", () => {
  it("puts every file under the skill's name, with VARIS.md and a generated LICENSE.txt", async () => {
    const files = await buildBundle(input());
    expect(files.map((f) => [f.path, f.executable])).toEqual([
      ["notes/SKILL.md", false],
      ["notes/scripts/run.sh", true],
      ["notes/VARIS.md", false],
      ["notes/LICENSE.txt", false],
    ]);
  });

  it("makes SKILL.md this agent's: fingerprint, licence file, and the VARIS.md line", async () => {
    expect((await asText(input()))["notes/SKILL.md"]).toBe(
      "---\nname: notes\ndescription: Takes notes.\nlicense: LICENSE.txt\nmetadata:\n" +
        "  varis-fingerprint: var_fgpt_00000000000001\n---\n\nBefore using this skill, read `VARIS.md`.\n\n# Notes\n",
    );
  });

  it("generates MIT's text with the owner and first year filled in", async () => {
    const licence = (await asText(input()))["notes/LICENSE.txt"];
    expect(licence).toContain("Copyright (c) 2026 Ada");
    expect(licence).toContain("Permission is hereby granted");
    expect(licence).not.toContain("<year>");
  });

  it("generates Varis's default, naming the fingerprint, with no identifier", async () => {
    const licence = (await asText(input({ licence: { spdxId: null, file: null } })))["notes/LICENSE.txt"];
    expect(licence.startsWith("Copyright (c) 2026 Ada\n")).toBe(true);
    expect(licence).toContain("var_fgpt_00000000000001");
  });

  it("puts the copyright line on top of a licence with no placeholder", async () => {
    const licence = (await asText(input({ licence: { spdxId: "GPL-3.0-only", file: null } })))["notes/LICENSE.txt"];
    expect(licence.startsWith("Copyright (c) 2026 Ada\n\nGNU GENERAL PUBLIC LICENSE")).toBe(true);
  });

  it("ships the creator's own licence file as it is, and names it", async () => {
    const files = await asText(input({
      files: [{ path: "SKILL.md", executable: false }, { path: "LICENSE", executable: false }],
      licence: { spdxId: "MIT", file: "LICENSE" },
    }));
    expect(Object.keys(files)).toEqual(["notes/SKILL.md", "notes/LICENSE", "notes/VARIS.md"]);
    expect(files["notes/LICENSE"]).toBe("Ada's own terms.\n");
    expect(files["notes/SKILL.md"]).toContain("license: LICENSE\n");
  });

  it("writes VARIS.md with the skill, fingerprint, updates, and the MCP server", async () => {
    const varis = (await asText(input()))["notes/VARIS.md"];
    expect(varis).toContain("version 3");
    expect(varis).toContain("`ada/notes`");
    expect(varis).toContain("var_fgpt_00000000000001");
    expect(varis).toContain("varis skills update ada/notes");
    expect(varis).toContain("/mcp");
    expect(varis).toContain("/docs/use/connect-an-assistant");
    expect(varis).not.toMatch(/claude/i);
  });
});
