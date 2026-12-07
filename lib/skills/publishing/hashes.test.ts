import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type BundleFile, bundleHash, gitBlobSha, isOutsideBundle } from "./hashes";

const A: BundleFile = { path: "SKILL.md", blobSha: "a".repeat(40), size: 100, executable: false };
const B: BundleFile = { path: "scripts/run.sh", blobSha: "b".repeat(40), size: 50, executable: true };

describe("bundleHash", () => {
  it("ignores the files' order", () => {
    expect(bundleHash([A, B])).toBe(bundleHash([B, A]));
  });

  it("changes with content, path, and the executable bit", () => {
    const base = bundleHash([A, B]);
    expect(bundleHash([A, { ...B, blobSha: "c".repeat(40) }])).not.toBe(base);
    expect(bundleHash([A, { ...B, path: "scripts/go.sh" }])).not.toBe(base);
    expect(bundleHash([A, { ...B, executable: false }])).not.toBe(base);
  });
});

describe("isOutsideBundle", () => {
  it("leaves out a creator's own VARIS.md at the top, and nothing else", () => {
    expect(isOutsideBundle("VARIS.md")).toBe(true);
    expect(isOutsideBundle("varis.md")).toBe(true);
    expect(isOutsideBundle("docs/VARIS.md")).toBe(false);
    expect(isOutsideBundle("listing.json")).toBe(false);
    expect(isOutsideBundle("SKILL.md")).toBe(false);
  });
});

describe("gitBlobSha", () => {
  it("matches git hash-object", () => {
    const dir = mkdtempSync(join(tmpdir(), "varis-blob-"));
    const path = join(dir, "f");
    const bytes = Buffer.from("hello\nworld\né\n");
    writeFileSync(path, bytes);
    const git = execFileSync("git", ["hash-object", path]).toString().trim();
    expect(gitBlobSha(bytes)).toBe(git);
  });
});
