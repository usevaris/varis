// What a skill declares about itself, and how big it may be: its listing,
// then its size limits.
//
// LISTING ----------------------------------------------------------------------
//
// A skill's listing, its price and categories, from SKILL.md's frontmatter
// `metadata` (the Agent Skills spec allows no other top-level fields; its
// reference validator rejects them):
//
//   metadata:
//     price: "500"
//     categories: "writing, Code Review"
//
//   price       whole cents, such as "500" for $5. An unquoted 500 reads the
//               same. Anything that isn't a whole number fails the skill: it
//               never falls back to free. Missing means free.
//   categories  category names separated by commas. Each is trimmed,
//               lowercased, and its spaces become hyphens ("Code Review" is
//               code-review). Names that aren't skill categories are left
//               out, with a notice. With none left, or none given, the skill
//               is listed uncategorised, and the member who connected GitHub
//               hears by email.
//
// Varis takes both keys out of SKILL.md before storing a version
// (prepareSkillMd in frontmatter.ts), so a price change is a listing
// update, never a new version, and agents never see either.

/** The metadata keys Varis reads its listing from. */
export const PRICE_KEY = "price";
export const CATEGORIES_KEY = "categories";

/** The most a price can be, so its credits fit Postgres's integer (N9). */
export const MAX_PRICE_CENTS = 21_474_836;

/** One cent in credits. One credit is $0.0001. */
const CREDITS_PER_CENT = 100;

export type Listing = {
  priceCredits: number;
  categories: string[];
  /** Names given that aren't skill categories, as normalised. */
  dropped: string[];
};

export type ReadListingResult =
  | { ok: true; listing: Listing }
  | { ok: false; problems: string[] };

/**
 * Reads the listing from the frontmatter's `metadata`, undefined when there
 * is none. `skillCategories` is every category a skill may take.
 */
export function readListing(
  metadata: unknown,
  skillCategories: ReadonlySet<string>,
): ReadListingResult {
  // No `metadata`, or one that isn't a map, reads as an empty map: free and
  // uncategorised.
  const m = typeof metadata === "object" && metadata !== null &&
      !Array.isArray(metadata)
    ? (metadata as Record<string, unknown>)
    : {};
  const problems: string[] = [];

  // The price: whole cents, or a problem. A dollar-looking price gets a hint
  // with the same amount in cents, never a silent conversion.
  const cents = readPrice(m[PRICE_KEY]);
  if (cents === null) {
    problems.push(
      `\`metadata.${PRICE_KEY}\` must be a whole number of cents, such as \`"100"\` for $1.${
        decimalHint(m[PRICE_KEY])
      }`,
    );
  }

  // The categories must be one string of names. A YAML list is refused
  // here, so the creator learns the format rather than seeing nothing match.
  const given = m[CATEGORIES_KEY];
  if (given !== undefined && given !== null && typeof given !== "string") {
    problems.push(
      `\`metadata.${CATEGORIES_KEY}\` must be text: category names separated by commas.`,
    );
  }

  if (problems.length > 0 || cents === null) return { ok: false, problems };

  // Clean the names up, then sort them into the ones Varis has and the
  // ones it doesn't. Unknown names are dropped, not fatal: the pipeline
  // turns `dropped` into a notice, and an empty `categories` into an email.
  // Prices are stored in credits: one cent is 100 credits.
  const names = typeof given === "string" ? normaliseCategories(given) : [];
  return {
    ok: true,
    listing: {
      priceCredits: cents * CREDITS_PER_CENT,
      categories: names.filter((n) => skillCategories.has(n)),
      dropped: names.filter((n) => !skillCategories.has(n)),
    },
  };
}

/** Whole cents, 0 when missing, or null when it isn't a whole number in range. */
function readPrice(value: unknown): number | null {
  // Missing means free. A number (YAML's unquoted 500) is taken as it is; a
  // string must be digits only, with spaces around it allowed. Anything
  // else, "5.00", "$5", "five", becomes NaN and fails the range check below.
  if (value === undefined || value === null) return 0;
  const cents = typeof value === "number"
    ? value
    : typeof value === "string" && /^\d+$/.test(value.trim())
    ? Number(value.trim())
    : NaN;
  return Number.isSafeInteger(cents) && cents >= 0 && cents <= MAX_PRICE_CENTS
    ? cents
    : null;
}

/**
 * For a price written in dollars, such as 2.50, the same price in cents. Never
 * applied: a decimal could be dollars or a typo, so it fails, with the hint.
 */
function decimalHint(value: unknown): string {
  // Matches "2.5", "2.50", or "$2.50": dollars, a point, one or two digits.
  // "2.5" means 2.50, so a single digit is padded to two.
  const text = typeof value === "number"
    ? String(value)
    : typeof value === "string"
    ? value.trim()
    : "";
  const match = /^\$?(\d+)\.(\d{1,2})$/.exec(text);
  if (!match) return "";
  const decimals = match[2].padEnd(2, "0");
  const cents = Number(match[1]) * 100 + Number(decimals);
  return ` For $${match[1]}.${decimals}, write \`"${cents}"\`.`;
}

/** "writing, Code Review,," as ["writing", "code-review"], each once. */
export function normaliseCategories(value: string): string[] {
  // Split on commas; trim each name, lowercase it, and turn runs of spaces
  // into one hyphen; drop empties left by stray commas; keep each once.
  const names = value
    .split(",")
    .map((n) => n.trim().toLowerCase().replace(/\s+/g, "-"))
    .filter((n) => n.length > 0);
  return [...new Set(names)];
}

// SIZE LIMITS ------------------------------------------------------------------
//
// For one skill (L1), the same for GitHub and uploads. They count the
// bundle: the folder's files minus a creator's own VARIS.md. The
// skill_versions checks in the database hold the same numbers.

/** Largest file: 1 MB. */
export const MAX_FILE_BYTES = 1_048_576;

/** Largest bundle, all files together: 5 MB. */
export const MAX_BUNDLE_BYTES = 5_242_880;

/** Most files in one skill. */
export const MAX_FILES = 200;

/** Longest path inside a skill, so its Storage key, prefix and encoding included, stays a sane length. */
export const MAX_PATH_LENGTH = 800;
