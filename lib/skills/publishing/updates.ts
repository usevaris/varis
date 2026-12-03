import { type ByteChange, type DiffFile } from "./diff";
import { skillMdBody } from "./frontmatter";

// How a new version relates to what came before, and what that means for
// agents: whether a new skill succeeds one that left (installs move free),
// and what an update to an existing skill costs.
//
// SUCCESSORS -------------------------------------------------------------------
//
// How alike two skills' files are, for rename and re-add detection (spec,
// "Identity, renames, and deprecation"): at SUCCESSOR_SIMILARITY or more, a
// new skill is the successor of one that left, and its installs move there.
//
// Files are compared by content, not path, weighted by bytes: the bytes of
// files whose content appears in both, over the larger skill's bytes. A
// matched file counts once per pair. SKILL.md is compared by its hash with
// the name line removed (skillMdNameFreeHash), because a rename always
// changes that line.

export const SUCCESSOR_SIMILARITY = 0.7;

export type FileFingerprint = {
  /** The blob SHA, or SKILL.md's name-free hash. */
  hash: string;
  size: number;
};

/** 0 to 1: the share of bytes the two skills have in common. */
export function similarity(a: FileFingerprint[], b: FileFingerprint[]): number {
  // Divide by the bigger skill, so a tiny new skill that shares one file
  // with a big old one doesn't count as its successor.
  const total = Math.max(sum(a), sum(b));
  if (total === 0) return 0;

  // Count how many times each content hash appears in skill `b`. A hash is
  // a file's content, so two identical files count as two.
  const remaining = new Map<string, number>();
  for (const f of b) remaining.set(f.hash, (remaining.get(f.hash) ?? 0) + 1);

  // Walk skill `a`'s files. Each one whose content `b` still has unmatched
  // adds its bytes to `matched`, and uses up one of `b`'s copies, so one
  // file in `b` never matches two in `a`. Paths don't matter: a file that
  // moved still matches.
  let matched = 0;
  for (const f of a) {
    const left = remaining.get(f.hash) ?? 0;
    if (left > 0) {
      matched += f.size;
      remaining.set(f.hash, left - 1);
    }
  }
  return matched / total;
}

function sum(files: FileFingerprint[]): number {
  return files.reduce((total, f) => total + f.size, 0);
}

// UPDATE TIERS -----------------------------------------------------------------
//
// An update's tier, decided once when the version is published (spec,
// "Update pricing"), against the skill's previous version as stored:
//
//   overhaul    20% of the install price. The update changed 70% or more:
//               bytes added plus removed over the previous version's bytes
//               (diff.ts, decision Q16). A full rewrite in place is over
//               100%.
//   qualifying  10%. Any of:
//               - a new script (.py, .sh, .js, .ts) of 200 bytes or more. A
//                 script whose blob SHA the previous version already had
//                 was moved or renamed, not added.
//               - a new heading at the body's highest level (the fewest `#`
//                 in the previous SKILL.md's body, Q18) with 200 bytes or
//                 more under it. Headings match ignoring case and spacing.
//               - the update that takes the running total past 30%: the sum
//                 of each update's change since the last qualifying or
//                 overhaul update (Q17).
//   free        everything else.
//
// Change is kept in basis points (1% is 100), so it's stored and summed as
// integers.

export type UpdateTier = "free" | "qualifying" | "overhaul";

export const OVERHAUL_BASIS_POINTS = 7000;
export const RUNNING_TOTAL_BASIS_POINTS = 3000;
/** The least a new script, or the content under a new heading, must hold. */
export const QUALIFYING_MIN_BYTES = 200;
export const SCRIPT_EXTENSIONS = [".py", ".sh", ".js", ".ts"];

/** An update's change as basis points of the previous version's bytes, rounded down. */
export function changeBasisPoints(change: ByteChange, previousBytes: number): number {
  if (previousBytes <= 0) return 0;
  return Math.floor(((change.added + change.removed) * 10_000) / previousBytes);
}

export type TierInput = {
  before: DiffFile[];
  after: DiffFile[];
  /** SKILL.md as stored, in each version. */
  beforeSkillMd: string;
  afterSkillMd: string;
  /** This update's change (changeBasisPoints). */
  change: number;
  /** The change summed over updates since the last qualifying or overhaul one. */
  changeSinceQualifying: number;
};

/** The tier of an update over the skill's previous version. */
export function classifyUpdateTier(input: TierInput): UpdateTier {
  if (input.change >= OVERHAUL_BASIS_POINTS) return "overhaul";
  if (
    hasNewScript(input.before, input.after) ||
    hasNewTopHeading(skillMdBody(input.beforeSkillMd), skillMdBody(input.afterSkillMd)) ||
    input.changeSinceQualifying + input.change > RUNNING_TOTAL_BASIS_POINTS
  ) {
    return "qualifying";
  }
  return "free";
}

/** A script at a new path, big enough, with content the previous version didn't have. */
function hasNewScript(before: DiffFile[], after: DiffFile[]): boolean {
  const oldPaths = new Set(before.map((f) => f.path));
  const oldContent = new Set(before.map((f) => f.blobSha));
  return after.some((f) =>
    !oldPaths.has(f.path) &&
    !oldContent.has(f.blobSha) &&
    f.size >= QUALIFYING_MIN_BYTES &&
    SCRIPT_EXTENSIONS.some((ext) => f.path.toLowerCase().endsWith(ext))
  );
}

/** A heading at the highest level that wasn't there, with enough under it. */
function hasNewTopHeading(beforeBody: string, afterBody: string): boolean {
  const before = sections(beforeBody);
  const after = sections(afterBody);
  // The highest level is the previous body's; a body with no headings
  // before takes the new one's.
  const levels = (before.length > 0 ? before : after).map((s) => s.level);
  if (levels.length === 0) return false;
  const top = Math.min(...levels);
  const seen = new Set(before.filter((s) => s.level === top).map((s) => s.heading));
  return after.some((s) => s.level === top && !seen.has(s.heading) && s.contentBytes >= QUALIFYING_MIN_BYTES);
}

type Section = { level: number; heading: string; contentBytes: number };

/**
 * The body's Markdown headings (ATX, `#` to `######`), each with the bytes
 * under it up to the next heading at its level or higher, so subheadings
 * count as content. Lines inside fenced code blocks aren't headings.
 */
function sections(body: string): Section[] {
  const lines = body.split(/\r?\n/);
  const found: { level: number; heading: string; line: number }[] = [];
  let fence: string | null = null;
  lines.forEach((line, i) => {
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (fence === null) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      return;
    }
    if (fence !== null) return;
    const heading = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(line);
    if (heading) found.push({ level: heading[1].length, heading: normaliseHeading(heading[2] ?? ""), line: i });
  });

  return found.map((h, n) => {
    const next = found.slice(n + 1).find((later) => later.level <= h.level);
    const content = lines.slice(h.line + 1, next?.line ?? lines.length).join("\n").trim();
    return { level: h.level, heading: h.heading, contentBytes: Buffer.byteLength(content, "utf8") };
  });
}

/** Case and spacing don't make a heading new. */
function normaliseHeading(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}
