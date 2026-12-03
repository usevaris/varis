import { describe, expect, it } from "vitest";
import {
  isIgnoredPath,
  isSafePath,
  MAX_FILE_BYTES,
  MAX_UPLOAD_FILES,
  normaliseRootName,
  uploadProblems,
} from "./upload-files";

describe("isIgnoredPath", () => {
  it("leaves out version control, dependencies, and operating-system files", () => {
    expect(isIgnoredPath(".git/HEAD")).toBe(true);
    expect(isIgnoredPath("notes/node_modules/x/index.js")).toBe(true);
    expect(isIgnoredPath("notes/.DS_Store")).toBe(true);
    expect(isIgnoredPath("notes/SKILL.md")).toBe(false);
    expect(isIgnoredPath("notes/.gitignore")).toBe(false);
  });
});

describe("isSafePath", () => {
  it("refuses paths that could leave the upload's folder", () => {
    expect(isSafePath("notes/SKILL.md")).toBe(true);
    expect(isSafePath("../SKILL.md")).toBe(false);
    expect(isSafePath("/SKILL.md")).toBe(false);
    expect(isSafePath("notes//SKILL.md")).toBe(false);
    expect(isSafePath("notes\\SKILL.md")).toBe(false);
  });
});

describe("normaliseRootName", () => {
  it("makes a folder's name a skill name", () => {
    expect(normaliseRootName("Release Notes (v2)")).toBe("release-notes-v2");
  });
});

describe("uploadProblems", () => {
  it("accepts a normal folder", () => {
    expect(uploadProblems([{ path: "SKILL.md", size: 100 }])).toEqual([]);
  });

  it("names a file over the limit, a duplicate, and an unsafe path", () => {
    const problems = uploadProblems([
      { path: "big.png", size: MAX_FILE_BYTES + 1 },
      { path: "a.md", size: 1 },
      { path: "a.md", size: 1 },
      { path: "../x", size: 1 },
    ]);
    expect(problems).toHaveLength(3);
    expect(problems[0]).toContain("big.png");
  });

  it("caps the files in one upload", () => {
    const files = Array.from(
      { length: MAX_UPLOAD_FILES + 1 },
      (_, i) => ({ path: `f${i}`, size: 1 }),
    );
    expect(uploadProblems(files)[0]).toContain(String(MAX_UPLOAD_FILES));
  });
});
