import { describe, expect, it } from "vitest";
import { bundleChange, type DiffFile, lineDiffBytes, MAX_EDITS } from "./diff";

const bytes = (text: string) => Buffer.from(text);
const diff = (a: string, b: string) => lineDiffBytes(bytes(a), bytes(b));

describe("lineDiffBytes", () => {
  it("counts nothing for identical text", () => {
    expect(diff("a\nb\n", "a\nb\n")).toEqual({ added: 0, removed: 0 });
  });

  it("counts an added line's bytes, line ending included", () => {
    expect(diff("a\nc\n", "a\nb\nc\n")).toEqual({ added: 2, removed: 0 });
  });

  it("counts a changed line as one removed and one added", () => {
    expect(diff("one\ntwo\nthree\n", "one\n2\nthree\n")).toEqual({ added: 2, removed: 4 });
  });

  it("finds the shortest edit, not a line-by-line comparison", () => {
    // Inserting a line at the top shifts every line; only the new one counts.
    const body = Array.from({ length: 50 }, (_, i) => `line ${i}\n`).join("");
    expect(diff(body, `new\n${body}`)).toEqual({ added: 4, removed: 0 });
    expect(diff("a\nb\nc\na\nb\nb\na\n", "c\nb\na\nb\na\nc\n")).toEqual({ added: 4, removed: 6 });
  });

  it("counts UTF-8 bytes, not characters", () => {
    expect(diff("", "é\n")).toEqual({ added: 3, removed: 0 });
  });

  it("counts a changed last line ending", () => {
    expect(diff("a", "a\n")).toEqual({ added: 2, removed: 1 });
  });

  it("counts binary files whole", () => {
    expect(lineDiffBytes(new Uint8Array([0, 1, 2]), new Uint8Array([0, 1]))).toEqual({ added: 2, removed: 3 });
  });

  it("compares lines as a multiset past the edit limit", () => {
    const old = Array.from({ length: MAX_EDITS + 10 }, (_, i) => `old ${i}\n`).join("");
    const rewritten = Array.from({ length: MAX_EDITS + 10 }, (_, i) => `new ${i}\n`).join("");
    expect(diff(old, rewritten)).toEqual({ added: bytes(rewritten).byteLength, removed: bytes(old).byteLength });
  });
});

describe("bundleChange", () => {
  const file = (path: string, blobSha: string, size: number): DiffFile => ({ path, blobSha, size });
  const contents: Record<string, string> = { old: "a\nb\n", new: "a\nc\n" };
  const read = async (_side: string, f: DiffFile) => bytes(contents[f.blobSha]);

  it("diffs files changed at the same path and skips unchanged ones", async () => {
    const before = [file("SKILL.md", "old", 4), file("run.sh", "same", 300)];
    const after = [file("SKILL.md", "new", 4), file("run.sh", "same", 300)];
    expect(await bundleChange(before, after, read)).toEqual({ added: 2, removed: 2 });
  });

  it("counts a moved file as nothing, and added or removed files whole", async () => {
    const before = [file("a.sh", "x", 100), file("gone.md", "g", 40)];
    const after = [file("scripts/a.sh", "x", 100), file("new.md", "n", 70)];
    expect(await bundleChange(before, after, read)).toEqual({ added: 70, removed: 40 });
  });

  it("reads only files whose content changed at the same path", async () => {
    const seen: string[] = [];
    const before = [file("SKILL.md", "old", 4), file("a.sh", "x", 100)];
    const after = [file("SKILL.md", "new", 4), file("b.sh", "x", 100)];
    await bundleChange(before, after, async (side, f) => {
      seen.push(`${side}:${f.path}`);
      return read(side, f);
    });
    expect(seen.sort()).toEqual(["after:SKILL.md", "before:SKILL.md"]);
  });
});

describe("lineDiffBytes on a long file of repeated lines", () => {
  it("finishes quickly", () => {
    const blank = "\n".repeat(500_000);
    const started = Date.now();
    const result = diff(`${blank}x\n${blank}`, `${blank}y\n${blank}z\n`);
    expect(result.removed).toBe(2);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
