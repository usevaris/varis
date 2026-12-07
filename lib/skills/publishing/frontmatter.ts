import { parse, parseDocument } from "yaml";
import { CATEGORIES_KEY, PRICE_KEY } from "./listing";

// Reading SKILL.md's frontmatter, the YAML block between `---` lines at the
// top, against the Agent Skills spec (agentskills.io/specification):
//
//   name           required. Normalised to the spec's shape, lowercase
//                  letters, digits, and single hyphens (normaliseSkillName),
//                  then at most 64 characters and equal to the folder's
//                  name. "Release Notes" is release-notes.
//   description    required. 1 to 1,024 characters.
//   license        optional. See license.ts.
//   compatibility  optional. Up to 500 characters.
//   metadata       optional. Strings to strings. Varis reads its listing,
//                  price and categories, from here (listing.ts), and checks
//                  those two keys there.
//   allowed-tools  optional. A string.
//
// Other keys pass through untouched: clients add their own.

export type SkillFrontmatter = {
  name: string;
  description: string;
  license?: string;
  /** Everything the block held, as parsed. */
  fields: Record<string, unknown>;
};

export type ParseSkillMdResult =
  | { ok: true; frontmatter: SkillFrontmatter }
  | { ok: false; problems: string[] };

/** The longest name the Agent Skills spec allows. */
const MAX_NAME_LENGTH = 64;

/**
 * A name in the spec's shape: "Ada's Release Notes!" is
 * "adas-release-notes". Accents come off letters, everything is lowercased,
 * apostrophes are dropped, spaces and underscores become hyphens, any other
 * punctuation is dropped, and runs of hyphens become one, with none at
 * either end. Empty when nothing usable is left.
 */
export function normaliseSkillName(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['\u2019]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Reads SKILL.md and checks its frontmatter. Never throws on bad input. */
export function parseSkillMd(
  text: string,
  folderName: string,
): ParseSkillMdResult {
  // Step 1: cut out the frontmatter, the lines between the first two `---`
  // lines at the very top. A SKILL.md without one can't be a skill.
  const block = frontmatterBlock(text);
  if (block === null) {
    return {
      ok: false,
      problems: [
        "`SKILL.md` must start with a frontmatter block between `---` lines.",
      ],
    };
  }

  // Step 2: read the YAML into plain values. Broken YAML, or YAML that's a
  // list or a single word rather than `key: value` lines, stops here with
  // the parser's first line as the reason.
  let fields: unknown;
  try {
    fields = parse(block.yaml);
  } catch (err) {
    const reason = err instanceof Error
      ? err.message.split("\n")[0]
      : "invalid YAML";
    return {
      ok: false,
      problems: [`The frontmatter isn't valid YAML: ${reason}`],
    };
  }
  if (typeof fields !== "object" || fields === null || Array.isArray(fields)) {
    return {
      ok: false,
      problems: ["The frontmatter must be a set of `key: value` lines."],
    };
  }

  // Step 3: check each field against the Agent Skills spec. Every problem
  // is collected, not just the first, so the creator fixes them in one go.
  const f = fields as Record<string, unknown>;
  const problems: string[] = [];

  // `name`: normalised first, so "Release Notes" reads as release-notes.
  // Then it must be there, short enough, and the same as the folder's name.
  const name = typeof f.name === "string" ? normaliseSkillName(f.name) : "";
  if (name === "") {
    problems.push("The frontmatter needs a `name`, such as `release-notes`.");
  } else if (name.length > MAX_NAME_LENGTH) {
    problems.push(`\`name\` must be ${MAX_NAME_LENGTH} characters or fewer.`);
  } else if (name !== folderName) {
    problems.push(
      `\`name\` reads as \`${name}\`, but the folder is \`${folderName}\`. Rename one so they match.`,
    );
  }

  // `description`: present, and no longer than the spec allows.
  if (typeof f.description !== "string" || f.description.trim().length === 0) {
    problems.push("The frontmatter needs a `description`.");
  } else if (f.description.length > 1024) {
    problems.push("`description` must be 1,024 characters or fewer.");
  }

  // The optional fields: when present, each must have the right type.
  // Whether `license` names a real licence is resolveLicence's job.
  if (f.license !== undefined && typeof f.license !== "string") {
    problems.push("`license` must be text, such as `MIT`.");
  }
  if (
    f.compatibility !== undefined &&
    (typeof f.compatibility !== "string" || f.compatibility.length > 500)
  ) {
    problems.push("`compatibility` must be text of 500 characters or fewer.");
  }
  const metadataIssue = f.metadata === undefined
    ? null
    : metadataProblem(f.metadata);
  if (metadataIssue) {
    problems.push(metadataIssue);
  }
  if (
    f["allowed-tools"] !== undefined && typeof f["allowed-tools"] !== "string"
  ) {
    problems.push("`allowed-tools` must be text.");
  }

  // Step 4: any problem fails the skill; otherwise hand back what the
  // pipeline needs, plus every field as parsed.
  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    frontmatter: {
      name,
      description: (f.description as string).trim(),
      license: f.license as string | undefined,
      fields: f,
    },
  };
}

/**
 * SKILL.md as Varis stores it: `name` set to its normalised form, and the
 * listing keys, `price` and `categories`, taken out of `metadata` (with
 * `metadata` itself if nothing else is in it). The rest of the file is kept
 * as written: comments, order, and formatting.
 *
 * Agents' clients check `name` against the spec, so they get the
 * normalised one. The bundle hash ignores the listing (a price change
 * updates the listing, not the version), and agents never see it. Returns
 * the text unchanged when there's nothing to change, so the file keeps its
 * Git blob SHA. Call it on a SKILL.md that parseSkillMd accepted, with the
 * name it returned.
 */
export function prepareSkillMd(text: string, name: string): string {
  const block = frontmatterBlock(text);
  if (block === null) return text;

  // parseDocument, unlike parse, keeps the YAML's comments, order, and
  // formatting, so writing it back changes only what's edited. Nothing to
  // edit: return the text untouched, byte for byte.
  const doc = parseDocument(block.yaml);
  const renamed = doc.get("name") !== name;
  const hasListing = doc.hasIn(["metadata", PRICE_KEY]) ||
    doc.hasIn(["metadata", CATEGORIES_KEY]);
  if (!renamed && !hasListing) return text;

  if (renamed) doc.set("name", name);

  // Delete the two keys. If `metadata` held nothing else, delete it too,
  // rather than leave an empty `metadata:` line behind.
  if (hasListing) {
    doc.deleteIn(["metadata", PRICE_KEY]);
    doc.deleteIn(["metadata", CATEGORIES_KEY]);
    const metadata = doc.get("metadata");
    if (
      metadata && typeof metadata === "object" && "items" in metadata &&
      Array.isArray(metadata.items) && metadata.items.length === 0
    ) {
      doc.delete("metadata");
    }
  }
  // Stitch the file back together: the opening `---`, the edited YAML, then
  // everything from the closing `---` on, unchanged.
  return text.slice(0, block.start) + doc.toString() + text.slice(block.end);
}

/** The frontmatter `metadata` key carrying the install's fingerprint: one per skill per agent. */
export const FINGERPRINT_KEY = "varis-fingerprint";

/** The line Varis puts at the top of every delivered SKILL.md's body. */
export const VARIS_MD_REFERENCE = "Before using this skill, read `VARIS.md`.";

/**
 * SKILL.md as one agent receives it, from the stored file: the install's
 * fingerprint in `metadata`, `license` naming the bundle's licence file,
 * and the reference to VARIS.md as the body's first line. The rest is kept
 * as written. Call it on a stored SKILL.md, which always has a frontmatter
 * block.
 */
export function deliverSkillMd(
  text: string,
  args: { fingerprint: string; licenceFile: string },
): string {
  const block = frontmatterBlock(text);
  if (block === null) {
    throw new Error("a stored SKILL.md has no frontmatter block");
  }

  // The frontmatter: set two keys, keeping everything else as written.
  // setIn creates `metadata` when the creator had none.
  const doc = parseDocument(block.yaml);
  doc.set("license", args.licenceFile);
  doc.setIn(["metadata", FINGERPRINT_KEY], args.fingerprint);

  // The body: the closing `---` line, then the reference line in a
  // paragraph of its own, then the creator's body.
  const rest = text.slice(block.end);
  const closing = /^---[ \t]*(\r?\n|$)/.exec(rest)![0];
  const body = rest.slice(closing.length);
  const newline = closing.endsWith("\r\n") ? "\r\n" : "\n";
  const gap = /^\r?\n/.test(body) ? "" : newline;
  return text.slice(0, block.start) + doc.toString() +
    `---${newline}${newline}${VARIS_MD_REFERENCE}${newline}${gap}${body}`;
}

/**
 * SKILL.md with the frontmatter's name line removed, for rename detection:
 * a renamed skill's SKILL.md differs from its old one only there. Hashed by
 * skillMdNameFreeHash (hashes.ts), which keeps node:crypto out of this
 * file, so the browser can check SKILL.md before an upload.
 */
export function skillMdNameFree(text: string): string {
  // Delete the frontmatter's `name: ...` line. Two SKILL.md files that
  // differ only in that line come out the same.
  const block = frontmatterBlock(text);
  return block === null ? text : text.slice(0, block.start) +
    block.yaml.replace(/^name[ \t]*:.*(\r?\n|$)/m, "") +
    text.slice(block.end);
}

/**
 * SKILL.md's body: everything after the frontmatter block, or the whole
 * text when there's no block.
 */
export function skillMdBody(text: string): string {
  const block = frontmatterBlock(text);
  if (block === null) return text;
  const rest = text.slice(block.end);
  return rest.replace(/^---[ \t]*(\r?\n|$)/, "");
}

/** The YAML between the opening and closing `---` lines, and where it sits. */
function frontmatterBlock(
  text: string,
): { yaml: string; start: number; end: number } | null {
  // The file must open with `---` on its own line. Some editors put an
  // invisible byte-order mark first, and Windows ends lines with \r\n; both
  // are allowed. `start` is where the YAML begins, just after that line.
  const opening = /^﻿?---[ \t]*\r?\n/.exec(text);
  if (!opening) return null;
  const start = opening[0].length;
  // The next line that is just `---` closes the block. `end` is where that
  // line begins, so the YAML is everything from `start` to `end`.
  const closing = /^---[ \t]*(\r?\n|$)/m.exec(text.slice(start));
  if (!closing) return null;
  const end = start + closing.index;
  return { yaml: text.slice(start, end), start, end };
}

/** Strings to strings, leaving the listing keys to listing.ts. */
/**
 * What's wrong with `metadata`, or null when it's fine. The spec allows text
 * keys with text values, one level deep, so a value that's itself a set of
 * fields or a list is named, with the flat form that fixes it. The listing
 * keys are read by their own rules (listing.ts).
 */
function metadataProblem(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "`metadata` must map text keys to text values, such as `author: Ada Lovelace`.";
  }
  for (const [key, v] of Object.entries(value)) {
    if (key === PRICE_KEY || key === CATEGORIES_KEY || typeof v === "string") {
      continue;
    }
    if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      const [inner] = Object.keys(v);
      return `\`metadata.${key}\` holds fields of its own, but metadata values must be text, one level deep. Flatten it${
        inner ? `, such as \`${key}-${inner}: ...\`` : ""
      }.`;
    }
    return `\`metadata.${key}\` must be text. Put it in quotes, such as \`${key}: "${
      String(v)
    }"\`.`;
  }
  return null;
}
