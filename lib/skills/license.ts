import { readFile } from "node:fs/promises";
import { join } from "node:path";
import spdx from "./spdx-licences.json";

// Settling a skill's licence. Every bundle an agent receives carries a
// licence file, and SKILL.md's frontmatter `license` names it (Phase 8 sets
// the field at delivery). This decides which file that is:
//
//   the creator's own file   a licence file in the skill's folder, found by
//                            name (license.txt first, then LICENSE,
//                            LICENCE, or COPYING, with or without .txt or
//                            .md), or named by the frontmatter, even inside
//                            a sentence such as Anthropic's "Complete terms
//                            in LICENSE.txt". It ships as it is.
//   a generated LICENSE.txt  when the folder has none: from SPDX's template
//                            when the frontmatter names an SPDX identifier
//                            such as MIT, otherwise Varis's default,
//                            proprietary and per agent.
//
// The frontmatter value can be:
//   missing or empty   no identifier: the creator's file, else the default.
//   an SPDX identifier recorded, for the listing to show the licence type.
//   a file name        that file.
//   a link             rejected.
//   anything else      rejected: an invalid identifier.
//
// The identifiers are SPDX's, from lib/skills/spdx-licences.json, which
// scripts/update-spdx-licences.mjs regenerates. Matching ignores case, as
// SPDX's own matching does, and records the canonical form.
//
// GENERATING LICENSE.txt (generatedLicenceText, at delivery). The licence's
// template from lib/licenses/templates/<identifier>.txt, its
// {{year}} and {{owner}} filled in with the year of the skill's first
// version and the owner's name. With no identifier, Varis's default,
// LicenseRef-Varis.txt: this copy licensed to the agent it was installed
// for, naming the install's {{fingerprint}}. The script that writes the SPDX identifiers writes the templates.

export type SkillLicence = {
  /** The SPDX identifier the frontmatter names, such as "MIT", or null. */
  spdxId: string | null;
  /**
   * The creator's own licence file, by path in the skill, or null when Varis
   * generates LICENSE.txt at delivery.
   */
  file: string | null;
};

export type ResolveLicenceResult =
  | { ok: true; licence: SkillLicence; warnings: string[] }
  | { ok: false; problem: string };

// Every SPDX identifier, keyed by its lowercase form, so "mit" finds "MIT".
// Built once, when the module loads.
const byLowerCase = new Map<string, { id: string; deprecated: boolean }>([
  ...spdx.ids.map((id) =>
    [id.toLowerCase(), { id, deprecated: false }] as const
  ),
  ...spdx.deprecated.map((id) =>
    [id.toLowerCase(), { id, deprecated: true }] as const
  ),
]);

/** The file Varis writes when the skill ships no licence of its own. */
export const GENERATED_LICENCE_FILE = "LICENSE.txt";

/** Licence file names at a skill's top level, in order of preference. */
const LICENCE_FILES = [
  /^licen[cs]e\.txt$/i,
  /^licen[cs]e$/i,
  /^licen[cs]e\.md$/i,
  /^copying(\.(txt|md))?$/i,
];

/**
 * Settles the licence. `field` is the frontmatter value, undefined when
 * absent; `paths` are the skill's files, relative to its folder.
 */
export function resolveLicence(
  field: string | undefined,
  paths: string[],
): ResolveLicenceResult {
  // A licence file the creator put in the folder, if any. It's the licence
  // whatever the frontmatter says, unless the frontmatter names another.
  const ownFile = creatorLicenceFile(paths);

  // Missing or empty: no identifier. The creator's file, or the default.
  const value = field?.trim() ?? "";
  if (value === "") {
    return { ok: true, licence: { spdxId: null, file: ownFile }, warnings: [] };
  }

  // A link can't be shipped or checked: refused.
  if (/https?:\/\/|www\./i.test(value)) {
    return {
      ok: false,
      problem:
        "`license` can't be a link. Use an SPDX identifier such as `MIT`, or put the licence in a file in the skill's folder and name it.",
    };
  }

  // A file in the folder, named outright or in a sentence: that file.
  const named = namedFile(value, paths);
  if (named) {
    return { ok: true, licence: { spdxId: null, file: named }, warnings: [] };
  }

  // An SPDX identifier: recorded, with the creator's file if there is one,
  // else LICENSE.txt generated from SPDX's template.
  const match = byLowerCase.get(value.toLowerCase());
  if (match) {
    const warnings = match.deprecated
      ? [
        `\`${match.id}\` is a deprecated SPDX identifier. Consider its replacement on spdx.org/licenses.`,
      ]
      : [];
    return { ok: true, licence: { spdxId: match.id, file: ownFile }, warnings };
  }

  // Neither a file nor an identifier: the creator has to fix it.
  return {
    ok: false,
    problem:
      `\`license: ${value}\` isn't an SPDX identifier or a file in this skill's folder. Use an identifier such as \`MIT\`, name a licence file in the folder, or remove the field.`,
  };
}

/** The creator's licence file at the skill's top level, by preference, or null. */
function creatorLicenceFile(paths: string[]): string | null {
  const topLevel = paths.filter((p) => !p.includes("/"));
  for (const pattern of LICENCE_FILES) {
    const found = topLevel.find((p) => pattern.test(p));
    if (found) return found;
  }
  return null;
}

/** The skill file the value is, or mentions by its full relative path. */
function namedFile(value: string, paths: string[]): string | null {
  // Try the whole value first, then each word in it, since a sentence names
  // the file somewhere in the middle. Each try drops a leading "./" and a
  // closing full stop, so "See ./LICENSE.txt." still finds "LICENSE.txt".
  // The first try that exactly matches a file in the skill wins.
  const candidates = [value, ...value.split(/[\s,;:()"'`]+/)]
    .map((t) => t.replace(/^\.\//, "").replace(/\.$/, ""))
    .filter((t) => t.length > 0);
  for (const candidate of candidates) {
    const exact = paths.find((p) => p === candidate);
    if (exact) return exact;
  }
  return null;
}

// GENERATED LICENCES -----------------------------------------------------------

/** Varis's default licence, an SPDX custom reference, in lib/licenses/templates/. */
export const DEFAULT_LICENCE_ID = "LicenseRef-Varis";

/** Where the templates live, one <identifier>.txt per licence. */
const TEMPLATES = join(process.cwd(), "lib", "licenses", "templates");

/**
 * LICENSE.txt for a version with no licence file of its own: the template
 * for `spdxId`, or Varis's default when it's null, filled in.
 */
export async function generatedLicenceText(args: {
  spdxId: string | null;
  ownerName: string;
  /** The year of the skill's first version. */
  year: number;
  fingerprint: string;
}): Promise<string> {
  // Only a known identifier names a file, so a stored value can never point
  // the read anywhere else.
  const id = args.spdxId ?? DEFAULT_LICENCE_ID;
  if (id !== DEFAULT_LICENCE_ID && byLowerCase.get(id.toLowerCase())?.id !== id) {
    throw new Error(`${id} isn't an SPDX identifier`);
  }
  const template = await readFile(join(TEMPLATES, `${id}.txt`), "utf8");
  return template
    .replaceAll("{{year}}", String(args.year))
    .replaceAll("{{owner}}", args.ownerName)
    .replaceAll("{{fingerprint}}", args.fingerprint);
}
