import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { tarGzip } from "./tar";

const MTIME = new Date("2026-12-02T10:00:00Z");
const text = (s: string) => new TextEncoder().encode(s);

let dir: string;
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Unpacks `archive` with the system's tar, as an agent's `curl | tar -xz` would. */
function unpack(archive: Buffer): string {
  dir = mkdtempSync(join(tmpdir(), "varis-tar-"));
  writeFileSync(join(dir, "bundle.tar.gz"), archive);
  execFileSync("tar", ["-xzf", "bundle.tar.gz"], { cwd: dir });
  return dir;
}

describe("tarGzip", () => {
  it("unpacks with tar to the same files, keeping the executable bit", () => {
    const out = unpack(tarGzip([
      { path: "notes/SKILL.md", bytes: text("# Notes\n"), executable: false },
      { path: "notes/scripts/run.sh", bytes: text("#!/bin/sh\necho hi\n"), executable: true },
      { path: "notes/empty.txt", bytes: new Uint8Array(), executable: false },
    ], MTIME));

    expect(readFileSync(join(out, "notes/SKILL.md"), "utf8")).toBe("# Notes\n");
    expect(readFileSync(join(out, "notes/scripts/run.sh"), "utf8")).toBe("#!/bin/sh\necho hi\n");
    expect(readFileSync(join(out, "notes/empty.txt"), "utf8")).toBe("");
    expect(statSync(join(out, "notes/scripts/run.sh")).mode & 0o777).toBe(0o755);
    expect(statSync(join(out, "notes/SKILL.md")).mode & 0o111).toBe(0);
    expect(statSync(join(out, "notes/SKILL.md")).mtime).toEqual(MTIME);
  });

  it("keeps paths over 100 bytes and non-ASCII paths whole", () => {
    const long = `notes/${"deep/".repeat(30)}file.md`;
    const out = unpack(tarGzip([
      { path: long, bytes: text("long"), executable: false },
      { path: "notes/café 🍰.md", bytes: text("cake"), executable: false },
    ], MTIME));

    expect(readFileSync(join(out, long), "utf8")).toBe("long");
    expect(readFileSync(join(out, "notes/café 🍰.md"), "utf8")).toBe("cake");
  });

  it("gives the same bytes for the same files, whatever their order", () => {
    const a = { path: "n/a.md", bytes: text("a"), executable: false };
    const b = { path: "n/b.md", bytes: text("b"), executable: false };
    expect(tarGzip([a, b], MTIME).equals(tarGzip([b, a], MTIME))).toBe(true);
    dir = mkdtempSync(join(tmpdir(), "varis-tar-"));
  });
});
