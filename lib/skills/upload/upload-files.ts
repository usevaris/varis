// The files of a dashboard upload, as both the browser and the server check
// them (U1). The browser checks first, so a creator hears about a 3 MB image
// before waiting on an upload; the server checks the same rules again,
// because the browser can't be trusted.
//
// One upload may hold several skills, as a repository may, so it has caps of
// its own on top of each skill's (L1, enforced by the pipeline).

import { MAX_FILE_BYTES } from "../publishing/listing";

export { MAX_FILE_BYTES };

/** Most files in one upload, across all its skills. */
export const MAX_UPLOAD_FILES = 1_000;

/** Largest upload, all files together: 25 MB. */
export const MAX_UPLOAD_BYTES = 26_214_400;

/** A file as the browser lists it: its path inside the picked folder. */
export type UploadFileEntry = { path: string; size: number };

/**
 * Folders and files nobody means to publish, left out before anything is
 * sent: version control, dependencies, and the files operating systems
 * leave behind.
 */
const IGNORED_FOLDERS = new Set([".git", "node_modules", "__MACOSX"]);
const IGNORED_FILES = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);

export function isIgnoredPath(path: string): boolean {
  const segments = path.split("/");
  const name = segments[segments.length - 1];
  return IGNORED_FILES.has(name) ||
    segments.slice(0, -1).some((s) => IGNORED_FOLDERS.has(s));
}

/**
 * A path inside the folder: forward slashes, no leading slash, no empty,
 * `.`, or `..` segment, and no control characters. Anything else could
 * write outside the upload's staging folder or confuse discovery.
 */
export function isSafePath(path: string): boolean {
  if (path.length === 0 || path.length > 1024) return false;
  // deno-lint-ignore no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return false;
  return path.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}

/**
 * The uploaded folder's name as a skill name, for a SKILL.md at its top
 * (spec, "Discovery"): lowercase, runs of anything else as one hyphen.
 */
export function normaliseRootName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

/** Every problem with the list, in words for the creator; empty when it's fine. */
export function uploadProblems(files: UploadFileEntry[]): string[] {
  const problems: string[] = [];
  if (files.length === 0) problems.push("The folder has no files to publish.");
  if (files.length > MAX_UPLOAD_FILES) {
    problems.push(
      `The folder has ${files.length} files. One upload holds up to ${MAX_UPLOAD_FILES}.`,
    );
  }
  const total = files.reduce((sum, f) => sum + f.size, 0);
  if (total > MAX_UPLOAD_BYTES) {
    problems.push(
      `The folder holds ${megabytes(total)}. One upload holds up to ${
        megabytes(MAX_UPLOAD_BYTES)
      }.`,
    );
  }
  for (const file of files) {
    if (!isSafePath(file.path)) {
      problems.push(`\`${file.path}\` isn't a path Varis can publish.`);
    } else if (file.size > MAX_FILE_BYTES) {
      problems.push(
        `\`${file.path}\` is ${megabytes(file.size)}. Each file must be ${
          megabytes(MAX_FILE_BYTES)
        } or smaller.`,
      );
    }
  }
  const paths = new Set<string>();
  for (const file of files) {
    if (paths.has(file.path)) problems.push(`\`${file.path}\` appears twice.`);
    paths.add(file.path);
  }
  return problems;
}

function megabytes(bytes: number): string {
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}
