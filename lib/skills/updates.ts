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
// "Update pricing"): free, qualifying (10% of the install price), or
// overhaul (20%).
//
// Phase 7 fills this in with the line diff, the new-script and new-heading
// rules, and the running total. Until then every update is free, which
// charges nobody for anything.

export type UpdateTier = "free" | "qualifying" | "overhaul";

/** The tier of an update over the skill's previous version. */
export function classifyUpdateTier(): UpdateTier {
  return "free";
}
