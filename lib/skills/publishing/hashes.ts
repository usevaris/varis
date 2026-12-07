import { createHash } from "node:crypto";
import { skillMdNameFree } from "./frontmatter";

// The hashes that identify skill content: a version's bundle hash, which
// says whether a skill changed, and Git's blob SHA, which identifies one
// file.
//
// BUNDLE HASH ------------------------------------------------------------------
//
// What a version is made of, and the hash that says whether it changed.
//
// The bundle is the skill folder's files, minus a creator's own VARIS.md
// (Varis writes its own at delivery), with the listing keys taken out of
// SKILL.md's metadata (prepareSkillMd). What Varis injects at delivery,
// the fingerprint, the reference line, VARIS.md, and a generated
// LICENSE.txt, is never part of it.
//
// The hash is SHA-256 over one line per file, sorted by path:
// `<mode> <blob SHA> <path>`. A Git blob SHA already identifies the content,
// so the bytes needn't be read to know whether anything changed. Mode counts:
// making a script executable is a change agents receive.

export type BundleFile = {
  /** Relative to the skill folder. */
  path: string;
  blobSha: string;
  size: number;
  executable: boolean;
};

/** True for a file in the skill folder that's never part of the bundle. */
export function isOutsideBundle(path: string): boolean {
  return /^varis\.md$/i.test(path);
}

/** The bundle's hash. Independent of the files' order. */
export function bundleHash(files: BundleFile[]): string {
  // Write one line per file, `<mode> <blob SHA> <path>`, sorted by path,
  // then hash all the lines together. Sorting makes the order files arrive
  // in irrelevant. It sorts by code unit, not by locale, so the hash never
  // depends on the machine computing it.
  //
  // Each blob SHA already fingerprints a file's content, so this hash
  // changes exactly when a file's content, path, or executable bit changes,
  // or a file is added or removed, without reading a single file.
  const lines = [...files]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((f) =>
      `${f.executable ? "100755" : "100644"} ${f.blobSha} ${f.path}\n`
    );
  return createHash("sha256").update(lines.join(""), "utf8").digest("hex");
}

// GIT BLOB SHA -----------------------------------------------------------------

/**
 * Git's blob SHA-1 for some bytes: SHA-1 of `blob <length>\0` then the
 * bytes. The SHA GitHub reports for the same file in a tree, so an upload
 * and a push of the same file share one stored object.
 */
export function gitBlobSha(bytes: Uint8Array): string {
  // Git hashes a short header, the word "blob", the byte count, and a zero
  // byte, followed by the file itself. Doing the same gives the exact SHA
  // GitHub lists for the file.
  return createHash("sha1")
    .update(`blob ${bytes.byteLength}\0`)
    .update(bytes)
    .digest("hex");
}

/**
 * SKILL.md's SHA-256 with the frontmatter's name line removed, for rename
 * detection: two SKILL.md files that differ only in that line get the same
 * hash.
 */
export function skillMdNameFreeHash(text: string): string {
  return createHash("sha256").update(skillMdNameFree(text), "utf8").digest(
    "hex",
  );
}
