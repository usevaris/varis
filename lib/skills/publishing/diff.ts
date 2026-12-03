// How much an update changed, in bytes, for its tier (spec, "Update
// pricing"; decision Q16): the bytes of lines added plus the bytes of lines
// removed, from a line diff, over the previous version's total bytes.
//
// FILE BY FILE (bundleChange)
//   - Same path, same blob SHA: unchanged, 0 bytes.
//   - Same path, new content: a line diff of the two (lineDiffBytes).
//   - A file that left one path and appears at another with the same blob
//     SHA moved: 0 bytes.
//   - Anything else that left counts all its bytes as removed, and anything
//     new all its bytes as added. So a file moved and edited at once counts
//     whole, both ways.
//
// LINE DIFF (lineDiffBytes)
//   Myers' algorithm finds the fewest lines to add and remove to turn one
//   text into the other; their bytes are the change. A line keeps its line
//   ending, so a changed line ending counts. Binary files, which have no
//   lines, count whole: all the old bytes removed, all the new added.
//
//   Myers' work grows with the number of edits and the file's length, so a
//   file changed past MAX_EDITS lines, or one that would take more than
//   MAX_STEPS steps (a long file of repeated lines), falls back to comparing
//   lines as a multiset, ignoring their order. That's a file mostly
//   rewritten, where order barely moves the result.
//
// https://neil.fraser.name/writing/diff/myers.pdf

/** A version's file as the diff needs it. */
export type DiffFile = { path: string; blobSha: string; size: number };

export type ByteChange = { added: number; removed: number };

/** Past this many line edits in one file, the multiset comparison is used. */
export const MAX_EDITS = 1000;

/** Past this many steps of the search in one file, the multiset comparison is used. */
const MAX_STEPS = 20_000_000;

/** Git's rule for spotting binary: a NUL byte in the first 8,000 bytes. */
const BINARY_SNIFF_BYTES = 8000;

/**
 * The bytes added and removed between two versions' files. `read` gets a
 * file's bytes from either side; it's called only for files whose content
 * changed at the same path.
 */
export async function bundleChange(
  before: DiffFile[],
  after: DiffFile[],
  read: (side: "before" | "after", file: DiffFile) => Promise<Uint8Array>,
): Promise<ByteChange> {
  const change: ByteChange = { added: 0, removed: 0 };
  const beforeByPath = new Map(before.map((f) => [f.path, f]));
  const afterPaths = new Set(after.map((f) => f.path));

  // Files at a path both sides have. Same content: nothing. New content:
  // diff the lines. Files only on one side are kept for the move check.
  const removed = before.filter((f) => !afterPaths.has(f.path));
  const added: DiffFile[] = [];
  for (const file of after) {
    const old = beforeByPath.get(file.path);
    if (!old) {
      added.push(file);
      continue;
    }
    if (old.blobSha === file.blobSha) continue;
    const [oldBytes, newBytes] = await Promise.all([read("before", old), read("after", file)]);
    const lines = lineDiffBytes(oldBytes, newBytes);
    change.added += lines.added;
    change.removed += lines.removed;
  }

  // Moves. Count how many removed files hold each content; a new file with
  // that content uses one up and costs nothing. The rest count whole.
  const removedByContent = new Map<string, number>();
  for (const f of removed) removedByContent.set(f.blobSha, (removedByContent.get(f.blobSha) ?? 0) + 1);
  for (const f of added) {
    const left = removedByContent.get(f.blobSha) ?? 0;
    if (left > 0) removedByContent.set(f.blobSha, left - 1);
    else change.added += f.size;
  }
  for (const f of removed) {
    const left = removedByContent.get(f.blobSha) ?? 0;
    if (left > 0) {
      change.removed += f.size;
      removedByContent.set(f.blobSha, left - 1);
    }
  }
  return change;
}

/** The bytes of the lines added and removed between two versions of a file. */
export function lineDiffBytes(before: Uint8Array, after: Uint8Array): ByteChange {
  const oldText = decodeText(before);
  const newText = decodeText(after);
  if (oldText === null || newText === null) return { added: after.byteLength, removed: before.byteLength };

  const a = splitLines(oldText);
  const b = splitLines(newText);

  // Lines both ends share can't be edits: skip them, which keeps the
  // search small for the usual update, a change in the middle.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);

  const edits = myersEdits(midA, midB) ?? multisetEdits(midA, midB);
  return {
    added: sumBytes(edits.added.map((i) => midB[i])),
    removed: sumBytes(edits.removed.map((i) => midA[i])),
  };
}

/** The bytes as text, or null when they're binary or not UTF-8. */
function decodeText(bytes: Uint8Array): string | null {
  if (bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Lines with their endings kept, so "a\n" and "a" differ. */
function splitLines(text: string): string[] {
  if (text === "") return [];
  return text.split(/(?<=\n)/);
}

function sumBytes(lines: string[]): number {
  return lines.reduce((total, line) => total + Buffer.byteLength(line, "utf8"), 0);
}

/** Indexes of lines removed from `a` and added from `b`. */
type Edits = { removed: number[]; added: number[] };

/**
 * Myers' shortest edit script, or null past MAX_EDITS.
 *
 * Picture a grid with `a`'s lines along the top (x) and `b`'s down the side
 * (y). A step right removes a line of `a`, a step down adds a line of `b`,
 * and where the two lines are equal a diagonal step is free. The search
 * goes out one edit at a time: after d edits, `v[k]` is the furthest x any
 * path reaches on diagonal k, where k = x - y. Each round's `v` is kept, so
 * once a path reaches the far corner it can be traced back.
 */
function myersEdits(a: string[], b: string[]): Edits | null {
  const n = a.length;
  const m = b.length;
  if (n + m === 0) return { removed: [], added: [] };

  // Compare numbers rather than strings in the inner loop.
  const ids = new Map<string, number>();
  const id = (line: string) => {
    let value = ids.get(line);
    if (value === undefined) ids.set(line, (value = ids.size));
    return value;
  };
  const ai = a.map(id);
  const bi = b.map(id);

  const limit = Math.min(n + m, MAX_EDITS);
  const offset = limit + 1;
  const v = new Int32Array(2 * limit + 3);
  const trace: Int32Array[] = [];
  let steps = 0;

  for (let d = 0; d <= limit; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      // Arrive on diagonal k with one more edit: from k + 1 by a step down
      // (adding a line of `b`), or from k - 1 by a step right (removing a
      // line of `a`), whichever reached further.
      let x = cameDown(v, offset, k, d) ? v[offset + k + 1] : v[offset + k - 1] + 1;
      let y = x - k;
      // Then take every free diagonal step.
      while (x < n && y < m && ai[x] === bi[y]) {
        x++;
        y++;
        steps++;
      }
      if (++steps > MAX_STEPS) return null;
      v[offset + k] = x;
      if (x >= n && y >= m) return backtrack(trace, offset, n, m, d);
    }
  }
  return null;
}

/** Whether the path on diagonal k arrived by a step down, from k + 1. */
function cameDown(v: Int32Array, offset: number, k: number, d: number): boolean {
  return k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]);
}

/**
 * Walks back from the corner (n, m), one edit per round. `trace[d]` holds
 * `v` as it was before round d, which says where round d's edit started.
 */
function backtrack(trace: Int32Array[], offset: number, n: number, m: number, edits: number): Edits {
  const result: Edits = { removed: [], added: [] };
  let x = n;
  let y = m;
  for (let d = edits; d > 0; d--) {
    const v = trace[d];
    const k = x - y;
    const down = cameDown(v, offset, k, d);
    const prevK = down ? k + 1 : k - 1;
    const prevX = v[offset + prevK];
    const prevY = prevX - prevK;
    // Back along the free diagonal steps to where this edit landed.
    while (x > prevX && y > prevY) {
      x--;
      y--;
    }
    if (down) result.added.push(prevY);
    else result.removed.push(prevX);
    x = prevX;
    y = prevY;
  }
  return result;
}

/**
 * The fallback: lines compared as a multiset. Each line of `a` that `b`
 * still has a copy of is kept; the rest of `a` is removed and the rest of
 * `b` added.
 */
function multisetEdits(a: string[], b: string[]): Edits {
  const counts = new Map<string, number>();
  for (const line of b) counts.set(line, (counts.get(line) ?? 0) + 1);
  const removed: number[] = [];
  a.forEach((line, i) => {
    const left = counts.get(line) ?? 0;
    if (left > 0) counts.set(line, left - 1);
    else removed.push(i);
  });
  const kept = new Map<string, number>();
  for (const line of a) kept.set(line, (kept.get(line) ?? 0) + 1);
  const added: number[] = [];
  b.forEach((line, i) => {
    const left = kept.get(line) ?? 0;
    if (left > 0) kept.set(line, left - 1);
    else added.push(i);
  });
  return { removed, added };
}
