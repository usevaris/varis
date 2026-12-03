import { describe, expect, it } from "vitest";
import { resolveLicence } from "./license";

describe("resolveLicence", () => {
  it("falls back to Varis's default when the field is missing or empty and the folder has no licence", () => {
    const fallback = { ok: true, licence: { spdxId: null, file: null }, warnings: [] };
    expect(resolveLicence(undefined, ["SKILL.md"])).toEqual(fallback);
    expect(resolveLicence("  ", ["SKILL.md"])).toEqual(fallback);
  });

  it("uses the creator's licence file even when the frontmatter names none", () => {
    expect(resolveLicence(undefined, ["SKILL.md", "License.TXT"])).toMatchObject({
      licence: { spdxId: null, file: "License.TXT" },
    });
    expect(resolveLicence(undefined, ["SKILL.md", "LICENSE"])).toMatchObject({
      licence: { file: "LICENSE" },
    });
  });

  it("prefers license.txt among several licence files, and ignores ones below the top level", () => {
    expect(resolveLicence(undefined, ["SKILL.md", "COPYING", "LICENSE.md", "license.txt"])).toMatchObject({
      licence: { file: "license.txt" },
    });
    expect(resolveLicence(undefined, ["SKILL.md", "docs/LICENSE.txt"])).toMatchObject({
      licence: { file: null },
    });
  });

  it("records an SPDX identifier in any case, generating the file when the folder has none", () => {
    expect(resolveLicence("mit", ["SKILL.md"])).toEqual({
      ok: true,
      licence: { spdxId: "MIT", file: null },
      warnings: [],
    });
  });

  it("records an SPDX identifier alongside the creator's own file", () => {
    expect(resolveLicence("Apache-2.0", ["SKILL.md", "LICENSE"])).toMatchObject({
      licence: { spdxId: "Apache-2.0", file: "LICENSE" },
    });
  });

  it("reads a field that names a file in the folder, including in a sentence", () => {
    const paths = ["SKILL.md", "TERMS.md", "LICENSE.txt"];
    expect(resolveLicence("TERMS.md", paths)).toMatchObject({ licence: { file: "TERMS.md" } });
    expect(resolveLicence("Complete terms in LICENSE.txt", paths)).toMatchObject({
      licence: { file: "LICENSE.txt" },
    });
    expect(resolveLicence("See ./LICENSE.txt.", paths)).toMatchObject({ licence: { file: "LICENSE.txt" } });
  });

  it("warns about a deprecated SPDX identifier", () => {
    const result = resolveLicence("GPL-2.0", ["SKILL.md"]);
    expect(result).toMatchObject({ ok: true, licence: { spdxId: "GPL-2.0" } });
    if (result.ok) expect(result.warnings[0]).toContain("deprecated");
  });

  it("rejects a link", () => {
    expect(resolveLicence("https://opensource.org/license/mit", ["SKILL.md"])).toMatchObject({
      ok: false,
      problem: expect.stringContaining("can't be a link"),
    });
  });

  it("rejects an unknown identifier, and a file that isn't there", () => {
    expect(resolveLicence("Do whatever", ["SKILL.md"]).ok).toBe(false);
    expect(resolveLicence("Complete terms in LICENSE.txt", ["SKILL.md"]).ok).toBe(false);
  });
});
